package smarthome.render;

import org.lwjgl.PointerBuffer;
import org.lwjgl.system.MemoryStack;
import org.lwjgl.vulkan.*;
import java.awt.image.BufferedImage;
import java.awt.image.DataBufferInt;
import java.nio.*;
import java.nio.file.*;
import java.util.concurrent.atomic.AtomicInteger;
import static org.lwjgl.system.MemoryUtil.*;
import static org.lwjgl.vulkan.VK10.*;
import static org.lwjgl.vulkan.VK11.vkEnumerateInstanceVersion;
import static org.lwjgl.vulkan.EXTDebugUtils.*;

/**
 * Minimal real Vulkan compute renderer. Host-coherent memory and synchronous
 * readback are intentional MVP choices.
 */
public final class VulkanRenderer implements Renderer {
    private static final int MAX_BOXES = 2048, MAX_PIXELS = 1920 * 1080, SCENE_BYTES = (20 + MAX_BOXES * 12) * 4,
            PIXEL_BYTES = MAX_PIXELS * 4;
    private VkInstance instance;
    private VkPhysicalDevice physical;
    private VkDevice device;
    private VkQueue queue;
    private int family;
    private long setLayout, pipelineLayout, pipeline, pool, set, commandPool;
    private VkCommandBuffer command;
    private Buffer scene, pixels;
    private String label = "Vulkan compute";
    private VkDebugUtilsMessengerCallbackEXT debugCallback;
    private long debugMessenger;
    private final AtomicInteger validationErrors = new AtomicInteger(), validationWarnings = new AtomicInteger();
    private final AtomicInteger loaderWarnings = new AtomicInteger();

    private record Buffer(long handle, long memory, ByteBuffer mapped) {
    }

    private static void ok(int code, String operation) {
        if (code != VK_SUCCESS)
            throw new IllegalStateException(operation + ": VkResult " + code);
    }

    public VulkanRenderer() throws Exception {
        try {
            initialize();
        } catch (Exception | LinkageError e) {
            close();
            throw e;
        }
    }

    private void initialize() throws Exception {
        try (MemoryStack stack = MemoryStack.stackPush()) {
            IntBuffer api = stack.ints(0);
            ok(vkEnumerateInstanceVersion(api), "Loader version");
            int version = VK_MAKE_VERSION(1, 3, 0);
            if (api.get(0) < version)
                throw new IllegalStateException("Vulkan 1.3+ loader required");
            VkApplicationInfo app = VkApplicationInfo.calloc(stack).sType$Default()
                    .pApplicationName(stack.UTF8("Smart Home Studio")).apiVersion(version);
            VkInstanceCreateInfo ci = VkInstanceCreateInfo.calloc(stack).sType$Default().pApplicationInfo(app);
            VkDebugUtilsMessengerCreateInfoEXT validation = configureValidation(stack, ci);
            PointerBuffer ptr = stack.mallocPointer(1);
            ok(vkCreateInstance(ci, null, ptr), "vkCreateInstance");
            instance = new VkInstance(ptr.get(0), ci);
            if (validation != null) {
                LongBuffer messenger = stack.mallocLong(1);
                ok(vkCreateDebugUtilsMessengerEXT(instance, validation, null, messenger), "Debug messenger");
                debugMessenger = messenger.get(0);
            }
            IntBuffer count = stack.ints(0);
            ok(vkEnumeratePhysicalDevices(instance, count, null), "Enumerate GPU");
            if (count.get(0) == 0)
                throw new IllegalStateException("No Vulkan GPU");
            PointerBuffer candidates = stack.mallocPointer(count.get(0));
            ok(vkEnumeratePhysicalDevices(instance, count, candidates), "Enumerate GPU");
            int best = -1;
            for (int i = 0; i < count.get(0); i++) {
                VkPhysicalDevice p = new VkPhysicalDevice(candidates.get(i), instance);
                VkPhysicalDeviceProperties props = VkPhysicalDeviceProperties.calloc(stack);
                vkGetPhysicalDeviceProperties(p, props);
                if (props.apiVersion() < VK_MAKE_VERSION(1, 3, 0))
                    continue;
                IntBuffer n = stack.ints(0);
                vkGetPhysicalDeviceQueueFamilyProperties(p, n, null);
                VkQueueFamilyProperties.Buffer families = VkQueueFamilyProperties.calloc(n.get(0), stack);
                vkGetPhysicalDeviceQueueFamilyProperties(p, n, families);
                for (int j = 0; j < n.get(0); j++)
                    if (families.get(j).queueCount() > 0
                            && (families.get(j).queueFlags() & VK_QUEUE_COMPUTE_BIT) != 0) {
                        int score = props.deviceType() == VK_PHYSICAL_DEVICE_TYPE_DISCRETE_GPU ? 2 : 1;
                        if (score > best) {
                            best = score;
                            physical = p;
                            family = j;
                            label = "Vulkan compute | " + props.deviceNameString() + " | "
                                    + VK_VERSION_MAJOR(props.apiVersion()) + "." + VK_VERSION_MINOR(props.apiVersion());
                        }
                        break;
                    }
            }
            if (physical == null)
                throw new IllegalStateException("No Vulkan 1.3 compute device");
            VkDeviceQueueCreateInfo.Buffer qci = VkDeviceQueueCreateInfo.calloc(1, stack);
            qci.get(0).sType$Default().queueFamilyIndex(family).pQueuePriorities(stack.floats(1));
            VkDeviceCreateInfo dci = VkDeviceCreateInfo.calloc(stack).sType$Default().pQueueCreateInfos(qci);
            ok(vkCreateDevice(physical, dci, null, ptr), "vkCreateDevice");
            device = new VkDevice(ptr.get(0), physical, dci);
            vkGetDeviceQueue(device, family, 0, ptr);
            queue = new VkQueue(ptr.get(0), device);
            scene = buffer(SCENE_BYTES);
            pixels = buffer(PIXEL_BYTES);
            LongBuffer out = stack.mallocLong(1);
            VkDescriptorSetLayoutBinding.Buffer bindings = VkDescriptorSetLayoutBinding.calloc(2, stack);
            for (int i = 0; i < 2; i++)
                bindings.get(i).binding(i).descriptorType(VK_DESCRIPTOR_TYPE_STORAGE_BUFFER).descriptorCount(1)
                        .stageFlags(VK_SHADER_STAGE_COMPUTE_BIT);
            VkDescriptorSetLayoutCreateInfo sl = VkDescriptorSetLayoutCreateInfo.calloc(stack).sType$Default()
                    .pBindings(bindings);
            ok(vkCreateDescriptorSetLayout(device, sl, null, out), "Descriptor layout");
            setLayout = out.get(0);
            VkPipelineLayoutCreateInfo pl = VkPipelineLayoutCreateInfo.calloc(stack).sType$Default()
                    .pSetLayouts(stack.longs(setLayout));
            ok(vkCreatePipelineLayout(device, pl, null, out), "Pipeline layout");
            pipelineLayout = out.get(0);
            byte[] bytes = Files
                    .readAllBytes(Path.of(System.getProperty("smarthome.shader", "build/shaders/room.comp.spv")));
            if (bytes.length == 0 || bytes.length % 4 != 0)
                throw new IllegalArgumentException("Invalid SPIR-V file");
            ByteBuffer spirv = memAlloc(bytes.length);
            long module = 0;
            try {
                spirv.put(bytes).flip();
                VkShaderModuleCreateInfo sm = VkShaderModuleCreateInfo.calloc(stack).sType$Default().pCode(spirv);
                ok(vkCreateShaderModule(device, sm, null, out), "Shader module");
                module = out.get(0);
                VkComputePipelineCreateInfo.Buffer cp = VkComputePipelineCreateInfo.calloc(1, stack);
                cp.get(0).sType$Default().layout(pipelineLayout);
                cp.get(0).stage().sType$Default().stage(VK_SHADER_STAGE_COMPUTE_BIT).module(module)
                        .pName(stack.UTF8("main"));
                ok(vkCreateComputePipelines(device, VK_NULL_HANDLE, cp, null, out), "Compute pipeline");
                pipeline = out.get(0);
            } finally {
                if (module != 0)
                    vkDestroyShaderModule(device, module, null);
                memFree(spirv);
            }
            VkDescriptorPoolSize.Buffer ps = VkDescriptorPoolSize.calloc(1, stack);
            ps.get(0).type(VK_DESCRIPTOR_TYPE_STORAGE_BUFFER).descriptorCount(2);
            VkDescriptorPoolCreateInfo dp = VkDescriptorPoolCreateInfo.calloc(stack).sType$Default().maxSets(1)
                    .pPoolSizes(ps);
            ok(vkCreateDescriptorPool(device, dp, null, out), "Descriptor pool");
            pool = out.get(0);
            VkDescriptorSetAllocateInfo da = VkDescriptorSetAllocateInfo.calloc(stack).sType$Default()
                    .descriptorPool(pool).pSetLayouts(stack.longs(setLayout));
            ok(vkAllocateDescriptorSets(device, da, out), "Allocate descriptors");
            set = out.get(0);
            VkWriteDescriptorSet.Buffer writes = VkWriteDescriptorSet.calloc(2, stack);
            Buffer[] bs = { scene, pixels };
            for (int i = 0; i < 2; i++) {
                VkDescriptorBufferInfo.Buffer bi = VkDescriptorBufferInfo.calloc(1, stack);
                bi.get(0).buffer(bs[i].handle()).offset(0).range(VK_WHOLE_SIZE);
                writes.get(i).sType$Default().dstSet(set).dstBinding(i)
                        .descriptorType(VK_DESCRIPTOR_TYPE_STORAGE_BUFFER).descriptorCount(1).pBufferInfo(bi);
            }
            vkUpdateDescriptorSets(device, writes, null);
            VkCommandPoolCreateInfo pc = VkCommandPoolCreateInfo.calloc(stack).sType$Default().queueFamilyIndex(family)
                    .flags(VK_COMMAND_POOL_CREATE_RESET_COMMAND_BUFFER_BIT);
            ok(vkCreateCommandPool(device, pc, null, out), "Command pool");
            commandPool = out.get(0);
            VkCommandBufferAllocateInfo ca = VkCommandBufferAllocateInfo.calloc(stack).sType$Default()
                    .commandPool(commandPool).level(VK_COMMAND_BUFFER_LEVEL_PRIMARY).commandBufferCount(1);
            ok(vkAllocateCommandBuffers(device, ca, ptr), "Allocate command buffer");
            command = new VkCommandBuffer(ptr.get(0), device);
        }
    }

    private VkDebugUtilsMessengerCreateInfoEXT configureValidation(MemoryStack stack,
            VkInstanceCreateInfo instanceInfo) {
        if (!Boolean.getBoolean("smarthome.validation"))
            return null;
        IntBuffer count = stack.ints(0);
        ok(vkEnumerateInstanceLayerProperties(count, null), "Enumerate validation layers");
        VkLayerProperties.Buffer layers = VkLayerProperties.calloc(count.get(0), stack);
        ok(vkEnumerateInstanceLayerProperties(count, layers), "Enumerate validation layers");
        if (layers.stream().noneMatch(layer -> layer.layerNameString().equals("VK_LAYER_KHRONOS_validation")))
            throw new IllegalStateException("VK_LAYER_KHRONOS_validation is unavailable");
        debugCallback = VkDebugUtilsMessengerCallbackEXT.create((severity, type, data, context) -> {
            boolean error = (severity & VK_DEBUG_UTILS_MESSAGE_SEVERITY_ERROR_BIT_EXT) != 0;
            if (error)
                validationErrors.incrementAndGet();
            else if ((type & (VK_DEBUG_UTILS_MESSAGE_TYPE_VALIDATION_BIT_EXT
                    | VK_DEBUG_UTILS_MESSAGE_TYPE_PERFORMANCE_BIT_EXT)) != 0)
                validationWarnings.incrementAndGet();
            else
                loaderWarnings.incrementAndGet();
            System.err.println("Vulkan " + (error ? "ERROR" : "WARNING") + " "
                    + VkDebugUtilsMessengerCallbackDataEXT.create(data).pMessageString());
            return VK_FALSE;
        });
        VkDebugUtilsMessengerCreateInfoEXT validation = VkDebugUtilsMessengerCreateInfoEXT.calloc(stack).sType$Default()
                .messageSeverity(
                        VK_DEBUG_UTILS_MESSAGE_SEVERITY_ERROR_BIT_EXT | VK_DEBUG_UTILS_MESSAGE_SEVERITY_WARNING_BIT_EXT)
                .messageType(
                        VK_DEBUG_UTILS_MESSAGE_TYPE_GENERAL_BIT_EXT | VK_DEBUG_UTILS_MESSAGE_TYPE_VALIDATION_BIT_EXT
                                | VK_DEBUG_UTILS_MESSAGE_TYPE_PERFORMANCE_BIT_EXT)
                .pfnUserCallback(debugCallback);
        instanceInfo.ppEnabledLayerNames(stack.pointers(stack.UTF8("VK_LAYER_KHRONOS_validation")))
                .ppEnabledExtensionNames(stack.pointers(stack.UTF8(VK_EXT_DEBUG_UTILS_EXTENSION_NAME)))
                .pNext(validation.address());
        return validation;
    }

    public int validationErrors() {
        return validationErrors.get();
    }

    public int validationWarnings() {
        return validationWarnings.get();
    }

    public int loaderWarnings() {
        return loaderWarnings.get();
    }

    private Buffer buffer(int bytes) {
        try (MemoryStack s = MemoryStack.stackPush()) {
            LongBuffer o = s.mallocLong(1);
            long b = 0, m = 0;
            try {
                VkBufferCreateInfo bi = VkBufferCreateInfo.calloc(s).sType$Default().size(bytes)
                        .usage(VK_BUFFER_USAGE_STORAGE_BUFFER_BIT).sharingMode(VK_SHARING_MODE_EXCLUSIVE);
                ok(vkCreateBuffer(device, bi, null, o), "Create buffer");
                b = o.get(0);
                VkMemoryRequirements req = VkMemoryRequirements.calloc(s);
                vkGetBufferMemoryRequirements(device, b, req);
                VkPhysicalDeviceMemoryProperties mp = VkPhysicalDeviceMemoryProperties.calloc(s);
                vkGetPhysicalDeviceMemoryProperties(physical, mp);
                int type = -1, flags = VK_MEMORY_PROPERTY_HOST_VISIBLE_BIT | VK_MEMORY_PROPERTY_HOST_COHERENT_BIT;
                for (int i = 0; i < mp.memoryTypeCount(); i++)
                    if ((req.memoryTypeBits() & (1 << i)) != 0
                            && (mp.memoryTypes(i).propertyFlags() & flags) == flags) {
                        type = i;
                        break;
                    }
                if (type < 0)
                    throw new IllegalStateException("Host coherent storage buffer not supported");
                VkMemoryAllocateInfo ai = VkMemoryAllocateInfo.calloc(s).sType$Default().allocationSize(req.size())
                        .memoryTypeIndex(type);
                ok(vkAllocateMemory(device, ai, null, o), "Allocate memory");
                m = o.get(0);
                ok(vkBindBufferMemory(device, b, m, 0), "Bind buffer");
                PointerBuffer p = s.mallocPointer(1);
                ok(vkMapMemory(device, m, 0, bytes, 0, p), "Map buffer");
                return new Buffer(b, m, memByteBuffer(p.get(0), bytes));
            } catch (RuntimeException e) {
                if (b != 0)
                    vkDestroyBuffer(device, b, null);
                if (m != 0)
                    vkFreeMemory(device, m, null);
                throw e;
            }
        }
    }

    public String name() {
        return label;
    }

    private static void vec(FloatBuffer b, Scene.Vec v) {
        b.put(v.x()).put(v.y()).put(v.z()).put(0);
    }

    public BufferedImage render(Scene.View view, int width, int height) {
        if (width < 1 || height < 1 || (long) width * height > MAX_PIXELS || view.boxes().size() > MAX_BOXES)
            throw new IllegalArgumentException("Vulkan preview capacity exceeded");
        FloatBuffer f = scene.mapped().order(ByteOrder.nativeOrder()).asFloatBuffer();
        f.put(width).put(height).put(view.boxes().size()).put(view.camera().scale());
        vec(f, view.camera().eye());
        vec(f, view.camera().right());
        vec(f, view.camera().up());
        vec(f, view.camera().forward());
        for (Scene.Box b : view.boxes()) {
            vec(f, b.min());
            vec(f, b.max());
            vec(f, b.color());
        }
        try (MemoryStack s = MemoryStack.stackPush()) {
            ok(vkResetCommandBuffer(command, 0), "Reset command");
            VkCommandBufferBeginInfo begin = VkCommandBufferBeginInfo.calloc(s).sType$Default()
                    .flags(VK_COMMAND_BUFFER_USAGE_ONE_TIME_SUBMIT_BIT);
            ok(vkBeginCommandBuffer(command, begin), "Begin command");
            vkCmdBindPipeline(command, VK_PIPELINE_BIND_POINT_COMPUTE, pipeline);
            vkCmdBindDescriptorSets(command, VK_PIPELINE_BIND_POINT_COMPUTE, pipelineLayout, 0, s.longs(set), null);
            vkCmdDispatch(command, (width + 7) / 8, (height + 7) / 8, 1);
            VkMemoryBarrier.Buffer barrier = VkMemoryBarrier.calloc(1, s);
            barrier.get(0).sType$Default().srcAccessMask(VK_ACCESS_SHADER_WRITE_BIT)
                    .dstAccessMask(VK_ACCESS_HOST_READ_BIT);
            vkCmdPipelineBarrier(command, VK_PIPELINE_STAGE_COMPUTE_SHADER_BIT, VK_PIPELINE_STAGE_HOST_BIT, 0, barrier,
                    null, null);
            ok(vkEndCommandBuffer(command), "End command");
            VkSubmitInfo.Buffer submit = VkSubmitInfo.calloc(1, s);
            submit.get(0).sType$Default().pCommandBuffers(s.pointers(command.address()));
            ok(vkQueueSubmit(queue, submit, VK_NULL_HANDLE), "Submit");
            ok(vkQueueWaitIdle(queue), "Readback wait");
        }
        BufferedImage im = new BufferedImage(width, height, BufferedImage.TYPE_INT_ARGB);
        pixels.mapped().order(ByteOrder.nativeOrder()).asIntBuffer()
                .get(((DataBufferInt) im.getRaster().getDataBuffer()).getData());
        return im;
    }

    private void free(Buffer b) {
        if (b != null) {
            vkUnmapMemory(device, b.memory());
            vkDestroyBuffer(device, b.handle(), null);
            vkFreeMemory(device, b.memory(), null);
        }
    }

    public void close() {
        if (device != null) {
            vkDeviceWaitIdle(device);
            if (commandPool != 0)
                vkDestroyCommandPool(device, commandPool, null);
            if (pool != 0)
                vkDestroyDescriptorPool(device, pool, null);
            if (pipeline != 0)
                vkDestroyPipeline(device, pipeline, null);
            if (pipelineLayout != 0)
                vkDestroyPipelineLayout(device, pipelineLayout, null);
            if (setLayout != 0)
                vkDestroyDescriptorSetLayout(device, setLayout, null);
            free(pixels);
            free(scene);
            vkDestroyDevice(device, null);
            device = null;
        }
        if (instance != null) {
            if (debugMessenger != 0)
                vkDestroyDebugUtilsMessengerEXT(instance, debugMessenger, null);
            vkDestroyInstance(instance, null);
            instance = null;
        }
        if (debugCallback != null) {
            debugCallback.free();
            debugCallback = null;
        }
    }
}
