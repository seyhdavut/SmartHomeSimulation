package smarthome.render;

import org.lwjgl.PointerBuffer;
import org.lwjgl.system.MemoryStack;
import org.lwjgl.vulkan.*;
import java.awt.image.BufferedImage;
import java.awt.image.DataBufferInt;
import java.nio.*;
import java.nio.file.*;
import java.util.Arrays;
import java.util.concurrent.atomic.AtomicInteger;
import static org.lwjgl.system.MemoryUtil.*;
import static org.lwjgl.vulkan.VK10.*;
import static org.lwjgl.vulkan.VK11.vkEnumerateInstanceVersion;
import static org.lwjgl.vulkan.EXTDebugUtils.*;

/** Persistent Vulkan compute renderer. Synchronous readback into host memory. */
public final class HouseVulkanRenderer implements AutoCloseable {
 private static final int MAX_PRIMS=4096,MAX_LIGHTS=16,MAX_ROOMS=24,MAX_GRID=400,MAX_PIXELS=1920*1080,TILE=24,MAX_REFS=700_000,HEADER=36,PRIM=20,
  SCENE_FLOATS=HEADER+MAX_PRIMS*PRIM+MAX_LIGHTS*8+MAX_ROOMS*8+MAX_ROOMS*MAX_GRID+MAX_PRIMS+(1920/TILE+1)*(1080/TILE+1)*2+MAX_REFS,
  SCENE_BYTES=SCENE_FLOATS*4,PIXEL_BYTES=MAX_PIXELS*4;
 private final float[] data=new float[SCENE_FLOATS];
 private VkInstance instance;private VkPhysicalDevice physical;private VkDevice device;private VkQueue queue;private int family;private long setLayout,pipelineLayout,pipeline,pool,set,commandPool;private VkCommandBuffer command;
 private Buffer scene,pixels;private String label="Vulkan compute";
 private VkDebugUtilsMessengerCallbackEXT debugCallback;
 private long debugMessenger;
 private final AtomicInteger validationErrors=new AtomicInteger(),validationWarnings=new AtomicInteger();
 private final AtomicInteger loaderWarnings=new AtomicInteger();
 private record Buffer(long handle,long memory,ByteBuffer mapped){}
 private static void ok(int code,String operation){if(code!=VK_SUCCESS)throw new IllegalStateException(operation+": VkResult "+code);}
 public HouseVulkanRenderer() throws Exception {try{initialize();}catch(Exception|LinkageError e){close();throw e;}}
 private void initialize() throws Exception {
  try(MemoryStack stack=MemoryStack.stackPush()){
   IntBuffer api=stack.ints(0);ok(vkEnumerateInstanceVersion(api),"Loader version");int version=VK_MAKE_VERSION(1,3,0);if(api.get(0)<version)throw new IllegalStateException("Vulkan 1.3+ loader required");
   VkApplicationInfo app=VkApplicationInfo.calloc(stack).sType$Default().pApplicationName(stack.UTF8("Smart Home Studio")).apiVersion(version);
   VkInstanceCreateInfo ci=VkInstanceCreateInfo.calloc(stack).sType$Default().pApplicationInfo(app);
   VkDebugUtilsMessengerCreateInfoEXT validation=configureValidation(stack,ci);
   PointerBuffer ptr=stack.mallocPointer(1);ok(vkCreateInstance(ci,null,ptr),"vkCreateInstance");instance=new VkInstance(ptr.get(0),ci);
   if(validation!=null){
    LongBuffer messenger=stack.mallocLong(1);
    ok(vkCreateDebugUtilsMessengerEXT(instance,validation,null,messenger),"Debug messenger");
    debugMessenger=messenger.get(0);
   }
   IntBuffer count=stack.ints(0);ok(vkEnumeratePhysicalDevices(instance,count,null),"Enumerate GPU");if(count.get(0)==0)throw new IllegalStateException("No Vulkan GPU");PointerBuffer candidates=stack.mallocPointer(count.get(0));ok(vkEnumeratePhysicalDevices(instance,count,candidates),"Enumerate GPU");int best=-1;
   for(int i=0;i<count.get(0);i++){VkPhysicalDevice p=new VkPhysicalDevice(candidates.get(i),instance);VkPhysicalDeviceProperties props=VkPhysicalDeviceProperties.calloc(stack);vkGetPhysicalDeviceProperties(p,props);if(props.apiVersion()<VK_MAKE_VERSION(1,3,0))continue;IntBuffer n=stack.ints(0);vkGetPhysicalDeviceQueueFamilyProperties(p,n,null);VkQueueFamilyProperties.Buffer families=VkQueueFamilyProperties.calloc(n.get(0),stack);vkGetPhysicalDeviceQueueFamilyProperties(p,n,families);for(int j=0;j<n.get(0);j++)if(families.get(j).queueCount()>0&&(families.get(j).queueFlags()&VK_QUEUE_COMPUTE_BIT)!=0){int score=props.deviceType()==VK_PHYSICAL_DEVICE_TYPE_DISCRETE_GPU?2:1;if(score>best){best=score;physical=p;family=j;label="Vulkan compute | "+props.deviceNameString()+" | "+VK_VERSION_MAJOR(props.apiVersion())+"."+VK_VERSION_MINOR(props.apiVersion());}break;}}
   if(physical==null)throw new IllegalStateException("No Vulkan 1.3 compute device");
   VkDeviceQueueCreateInfo.Buffer qci=VkDeviceQueueCreateInfo.calloc(1,stack);qci.get(0).sType$Default().queueFamilyIndex(family).pQueuePriorities(stack.floats(1));VkDeviceCreateInfo dci=VkDeviceCreateInfo.calloc(stack).sType$Default().pQueueCreateInfos(qci);ok(vkCreateDevice(physical,dci,null,ptr),"vkCreateDevice");device=new VkDevice(ptr.get(0),physical,dci);vkGetDeviceQueue(device,family,0,ptr);queue=new VkQueue(ptr.get(0),device);
   // Shader inputs belong in device memory the host can write; the readback needs cached host memory.
   scene=buffer(SCENE_BYTES,VK_MEMORY_PROPERTY_DEVICE_LOCAL_BIT);pixels=buffer(PIXEL_BYTES,VK_MEMORY_PROPERTY_HOST_CACHED_BIT);
   LongBuffer out=stack.mallocLong(1);VkDescriptorSetLayoutBinding.Buffer bindings=VkDescriptorSetLayoutBinding.calloc(2,stack);for(int i=0;i<2;i++)bindings.get(i).binding(i).descriptorType(VK_DESCRIPTOR_TYPE_STORAGE_BUFFER).descriptorCount(1).stageFlags(VK_SHADER_STAGE_COMPUTE_BIT);VkDescriptorSetLayoutCreateInfo sl=VkDescriptorSetLayoutCreateInfo.calloc(stack).sType$Default().pBindings(bindings);ok(vkCreateDescriptorSetLayout(device,sl,null,out),"Descriptor layout");setLayout=out.get(0);
   VkPipelineLayoutCreateInfo pl=VkPipelineLayoutCreateInfo.calloc(stack).sType$Default().pSetLayouts(stack.longs(setLayout));ok(vkCreatePipelineLayout(device,pl,null,out),"Pipeline layout");pipelineLayout=out.get(0);
   byte[] bytes=Files.readAllBytes(Path.of(System.getProperty("smarthome.shader","build/shaders/house.comp.spv")));if(bytes.length==0||bytes.length%4!=0)throw new IllegalArgumentException("Invalid SPIR-V file");ByteBuffer spirv=memAlloc(bytes.length);long module=0;try{spirv.put(bytes).flip();VkShaderModuleCreateInfo sm=VkShaderModuleCreateInfo.calloc(stack).sType$Default().pCode(spirv);ok(vkCreateShaderModule(device,sm,null,out),"Shader module");module=out.get(0);VkComputePipelineCreateInfo.Buffer cp=VkComputePipelineCreateInfo.calloc(1,stack);cp.get(0).sType$Default().layout(pipelineLayout);cp.get(0).stage().sType$Default().stage(VK_SHADER_STAGE_COMPUTE_BIT).module(module).pName(stack.UTF8("main"));ok(vkCreateComputePipelines(device,VK_NULL_HANDLE,cp,null,out),"Compute pipeline");pipeline=out.get(0);}finally{if(module!=0)vkDestroyShaderModule(device,module,null);memFree(spirv);}
   VkDescriptorPoolSize.Buffer ps=VkDescriptorPoolSize.calloc(1,stack);ps.get(0).type(VK_DESCRIPTOR_TYPE_STORAGE_BUFFER).descriptorCount(2);VkDescriptorPoolCreateInfo dp=VkDescriptorPoolCreateInfo.calloc(stack).sType$Default().maxSets(1).pPoolSizes(ps);ok(vkCreateDescriptorPool(device,dp,null,out),"Descriptor pool");pool=out.get(0);VkDescriptorSetAllocateInfo da=VkDescriptorSetAllocateInfo.calloc(stack).sType$Default().descriptorPool(pool).pSetLayouts(stack.longs(setLayout));ok(vkAllocateDescriptorSets(device,da,out),"Allocate descriptors");set=out.get(0);
   VkWriteDescriptorSet.Buffer writes=VkWriteDescriptorSet.calloc(2,stack);Buffer[] bs={scene,pixels};for(int i=0;i<2;i++){VkDescriptorBufferInfo.Buffer bi=VkDescriptorBufferInfo.calloc(1,stack);bi.get(0).buffer(bs[i].handle()).offset(0).range(VK_WHOLE_SIZE);writes.get(i).sType$Default().dstSet(set).dstBinding(i).descriptorType(VK_DESCRIPTOR_TYPE_STORAGE_BUFFER).descriptorCount(1).pBufferInfo(bi);}vkUpdateDescriptorSets(device,writes,null);
   VkCommandPoolCreateInfo pc=VkCommandPoolCreateInfo.calloc(stack).sType$Default().queueFamilyIndex(family).flags(VK_COMMAND_POOL_CREATE_RESET_COMMAND_BUFFER_BIT);ok(vkCreateCommandPool(device,pc,null,out),"Command pool");commandPool=out.get(0);VkCommandBufferAllocateInfo ca=VkCommandBufferAllocateInfo.calloc(stack).sType$Default().commandPool(commandPool).level(VK_COMMAND_BUFFER_LEVEL_PRIMARY).commandBufferCount(1);ok(vkAllocateCommandBuffers(device,ca,ptr),"Allocate command buffer");command=new VkCommandBuffer(ptr.get(0),device);
  }
 }
 private VkDebugUtilsMessengerCreateInfoEXT configureValidation(MemoryStack stack,VkInstanceCreateInfo instanceInfo){
  if(!Boolean.getBoolean("smarthome.validation"))return null;
  IntBuffer count=stack.ints(0);
  ok(vkEnumerateInstanceLayerProperties(count,null),"Enumerate validation layers");
  VkLayerProperties.Buffer layers=VkLayerProperties.calloc(count.get(0),stack);
  ok(vkEnumerateInstanceLayerProperties(count,layers),"Enumerate validation layers");
  if(layers.stream().noneMatch(layer->layer.layerNameString().equals("VK_LAYER_KHRONOS_validation")))
   throw new IllegalStateException("VK_LAYER_KHRONOS_validation is unavailable");
  debugCallback=VkDebugUtilsMessengerCallbackEXT.create((severity,type,data,context)->{
   boolean error=(severity&VK_DEBUG_UTILS_MESSAGE_SEVERITY_ERROR_BIT_EXT)!=0;
   if(error)validationErrors.incrementAndGet();
   else if((type&(VK_DEBUG_UTILS_MESSAGE_TYPE_VALIDATION_BIT_EXT|VK_DEBUG_UTILS_MESSAGE_TYPE_PERFORMANCE_BIT_EXT))!=0)validationWarnings.incrementAndGet();
   else loaderWarnings.incrementAndGet();
   System.err.println("Vulkan "+(error?"ERROR":"WARNING")+" "+VkDebugUtilsMessengerCallbackDataEXT.create(data).pMessageString());
   return VK_FALSE;
  });
  VkDebugUtilsMessengerCreateInfoEXT validation=VkDebugUtilsMessengerCreateInfoEXT.calloc(stack).sType$Default()
   .messageSeverity(VK_DEBUG_UTILS_MESSAGE_SEVERITY_ERROR_BIT_EXT|VK_DEBUG_UTILS_MESSAGE_SEVERITY_WARNING_BIT_EXT)
   .messageType(VK_DEBUG_UTILS_MESSAGE_TYPE_GENERAL_BIT_EXT|VK_DEBUG_UTILS_MESSAGE_TYPE_VALIDATION_BIT_EXT|VK_DEBUG_UTILS_MESSAGE_TYPE_PERFORMANCE_BIT_EXT)
   .pfnUserCallback(debugCallback);
  instanceInfo.ppEnabledLayerNames(stack.pointers(stack.UTF8("VK_LAYER_KHRONOS_validation")))
   .ppEnabledExtensionNames(stack.pointers(stack.UTF8(VK_EXT_DEBUG_UTILS_EXTENSION_NAME))).pNext(validation.address());
  return validation;
 }
 public int validationErrors(){return validationErrors.get();}
 public int validationWarnings(){return validationWarnings.get();}
 public int loaderWarnings(){return loaderWarnings.get();}
 private Buffer buffer(int bytes,int preferred){try(MemoryStack s=MemoryStack.stackPush()){LongBuffer o=s.mallocLong(1);long b=0,m=0;try{VkBufferCreateInfo bi=VkBufferCreateInfo.calloc(s).sType$Default().size(bytes).usage(VK_BUFFER_USAGE_STORAGE_BUFFER_BIT).sharingMode(VK_SHARING_MODE_EXCLUSIVE);ok(vkCreateBuffer(device,bi,null,o),"Create buffer");b=o.get(0);VkMemoryRequirements req=VkMemoryRequirements.calloc(s);vkGetBufferMemoryRequirements(device,b,req);VkPhysicalDeviceMemoryProperties mp=VkPhysicalDeviceMemoryProperties.calloc(s);vkGetPhysicalDeviceMemoryProperties(physical,mp);int type=-1,flags=VK_MEMORY_PROPERTY_HOST_VISIBLE_BIT|VK_MEMORY_PROPERTY_HOST_COHERENT_BIT;for(int wanted:new int[]{flags|preferred,flags}){for(int i=0;i<mp.memoryTypeCount();i++)if((req.memoryTypeBits()&(1<<i))!=0&&(mp.memoryTypes(i).propertyFlags()&wanted)==wanted){type=i;break;}if(type>=0)break;}if(type<0)throw new IllegalStateException("Host coherent storage buffer not supported");VkMemoryAllocateInfo ai=VkMemoryAllocateInfo.calloc(s).sType$Default().allocationSize(req.size()).memoryTypeIndex(type);ok(vkAllocateMemory(device,ai,null,o),"Allocate memory");m=o.get(0);ok(vkBindBufferMemory(device,b,m,0),"Bind buffer");PointerBuffer p=s.mallocPointer(1);ok(vkMapMemory(device,m,0,bytes,0,p),"Map buffer");return new Buffer(b,m,memByteBuffer(p.get(0),bytes));}catch(RuntimeException e){if(b!=0)vkDestroyBuffer(device,b,null);if(m!=0)vkFreeMemory(device,m,null);throw e;}}}
 public String name(){return label;}
 private void vec(int at,Scene.Vec v,float w){data[at]=v.x();data[at+1]=v.y();data[at+2]=v.z();data[at+3]=w;}
 /** Renders one frame; samples is 1 or 2 rays per pixel. */
 public BufferedImage render(DollScene view,int width,int height,int samples){
  if(width<1||height<1||width>1920||height>1080)throw new IllegalArgumentException("Vulkan frame size exceeded");
  scene.mapped().order(ByteOrder.nativeOrder()).asFloatBuffer().put(data,0,upload(view,width,height,samples));
  try(MemoryStack s=MemoryStack.stackPush()){ok(vkResetCommandBuffer(command,0),"Reset command");VkCommandBufferBeginInfo begin=VkCommandBufferBeginInfo.calloc(s).sType$Default().flags(VK_COMMAND_BUFFER_USAGE_ONE_TIME_SUBMIT_BIT);ok(vkBeginCommandBuffer(command,begin),"Begin command");vkCmdBindPipeline(command,VK_PIPELINE_BIND_POINT_COMPUTE,pipeline);vkCmdBindDescriptorSets(command,VK_PIPELINE_BIND_POINT_COMPUTE,pipelineLayout,0,s.longs(set),null);vkCmdDispatch(command,(width+7)/8,(height+7)/8,1);VkMemoryBarrier.Buffer barrier=VkMemoryBarrier.calloc(1,s);barrier.get(0).sType$Default().srcAccessMask(VK_ACCESS_SHADER_WRITE_BIT).dstAccessMask(VK_ACCESS_HOST_READ_BIT);vkCmdPipelineBarrier(command,VK_PIPELINE_STAGE_COMPUTE_SHADER_BIT,VK_PIPELINE_STAGE_HOST_BIT,0,barrier,null,null);ok(vkEndCommandBuffer(command),"End command");VkSubmitInfo.Buffer submit=VkSubmitInfo.calloc(1,s);submit.get(0).sType$Default().pCommandBuffers(s.pointers(command.address()));ok(vkQueueSubmit(queue,submit,VK_NULL_HANDLE),"Submit");ok(vkQueueWaitIdle(queue),"Readback wait");}
  BufferedImage im=new BufferedImage(width,height,BufferedImage.TYPE_INT_RGB);pixels.mapped().order(ByteOrder.nativeOrder()).asIntBuffer().get(((DataBufferInt)im.getRaster().getDataBuffer()).getData());return im;
 }
 /** Fills the staging array: header, primitives, lights, rooms, shadow casters and per tile primitive lists. */
 private int upload(DollScene view,int width,int height,int samples){
  int count=Math.min(view.prims.size(),MAX_PRIMS),lampCount=Math.min(view.lights.size(),MAX_LIGHTS),roomCount=Math.min(view.rooms.size(),MAX_ROOMS);
  DollScene.Camera camera=view.camera;
  int prims=HEADER,lights=prims+count*PRIM,rooms=lights+lampCount*8,at=rooms+roomCount*8;
  for(int i=0;i<count;i++){DollScene.Prim p=view.prims.get(i);int j=prims+i*PRIM;vec(j,p.center(),p.shape());vec(j+4,p.half(),p.flags());vec(j+8,p.ax(),p.alpha());vec(j+12,p.ay(),p.emissive());vec(j+16,p.color(),p.param());}
  for(int i=0;i<lampCount;i++){DollScene.Light l=view.lights.get(i);vec(lights+i*8,l.position(),l.intensity());vec(lights+i*8+4,l.color(),0);}
  for(int i=0;i<roomCount;i++){DollScene.RoomArea r=view.rooms.get(i);int j=rooms+i*8,cells=Math.min(r.temperatures().length,MAX_GRID);data[j]=r.x0();data[j+1]=r.z0();data[j+2]=r.x1();data[j+3]=r.z1();data[j+4]=at;data[j+5]=r.cols();data[j+6]=r.rows();System.arraycopy(r.temperatures(),0,data,at,cells);at+=cells;}
  int casters=at;
  for(int i=0;i<count;i++)if((view.prims.get(i).flags()&DollScene.SHADOW)!=0)data[at++]=i;
  int casterCount=at-casters;
  int across=(width+TILE-1)/TILE,down=(height+TILE-1)/TILE,tiles=at,indices=tiles+across*down*2;
  int[][] bounds=new int[count][];int[] sizes=new int[across*down];
  for(int i=0;i<count;i++){int[] b=tileBounds(view.prims.get(i),camera,width,height,across,down);bounds[i]=b;if(b!=null)for(int y=b[1];y<=b[3];y++)for(int x=b[0];x<=b[2];x++)sizes[y*across+x]++;}
  int total=0;int[] next=new int[across*down];
  for(int t=0;t<sizes.length;t++){int n=Math.min(sizes[t],MAX_REFS-total);data[tiles+t*2]=total;data[tiles+t*2+1]=n;next[t]=total;sizes[t]=total+n;total+=n;}
  for(int i=0;i<count;i++){int[] b=bounds[i];if(b!=null)for(int y=b[1];y<=b[3];y++)for(int x=b[0];x<=b[2];x++){int t=y*across+x;if(next[t]<sizes[t])data[indices+next[t]++]=i;}}
  Arrays.fill(data,0,HEADER,0);
  data[0]=width;data[1]=height;data[2]=count;data[3]=camera.scale();vec(4,camera.eye(),0);vec(8,camera.right(),0);vec(12,camera.up(),0);vec(16,camera.forward(),0);
  data[20]=view.daylight;data[21]=samples;data[23]=view.heatmap?1:0;data[24]=prims;data[25]=lampCount;data[26]=lights;data[27]=rooms;data[28]=casters;data[29]=casterCount;data[30]=tiles;data[31]=indices;data[32]=across;
  return indices+total;
 }
 private static int[] tileBounds(DollScene.Prim p,DollScene.Camera camera,int width,int height,int across,int down){
  Scene.Vec x=p.ax().mul(p.half().x()),y=p.ay().mul(p.half().y()),z=p.ax().cross(p.ay()).mul(p.half().z());
  float aspect=(float)width/height,minX=1e9f,minY=1e9f,maxX=-1e9f,maxY=-1e9f;int behind=0;
  for(int i=0;i<8;i++){
   Scene.Vec q=p.center().add(x.mul((i&1)==0?-1:1)).add(y.mul((i&2)==0?-1:1)).add(z.mul((i&4)==0?-1:1)).sub(camera.eye());
   float depth=q.dot(camera.forward());
   if(depth<.05f){behind++;continue;}
   float sx=(q.dot(camera.right())/depth/(camera.scale()*aspect)+1)*.5f*width,sy=(1-q.dot(camera.up())/depth/camera.scale())*.5f*height;
   minX=Math.min(minX,sx);maxX=Math.max(maxX,sx);minY=Math.min(minY,sy);maxY=Math.max(maxY,sy);
  }
  if(behind==8)return null;
  if(behind>0)return new int[]{0,0,across-1,down-1};
  if(maxX<0||maxY<0||minX>=width||minY>=height)return null;
  return new int[]{Math.clamp((int)(minX-1)/TILE,0,across-1),Math.clamp((int)(minY-1)/TILE,0,down-1),Math.clamp((int)(maxX+1)/TILE,0,across-1),Math.clamp((int)(maxY+1)/TILE,0,down-1)};
 }
 private void free(Buffer b){if(b!=null){vkUnmapMemory(device,b.memory());vkDestroyBuffer(device,b.handle(),null);vkFreeMemory(device,b.memory(),null);}}
 public void close(){if(device!=null){vkDeviceWaitIdle(device);if(commandPool!=0)vkDestroyCommandPool(device,commandPool,null);if(pool!=0)vkDestroyDescriptorPool(device,pool,null);if(pipeline!=0)vkDestroyPipeline(device,pipeline,null);if(pipelineLayout!=0)vkDestroyPipelineLayout(device,pipelineLayout,null);if(setLayout!=0)vkDestroyDescriptorSetLayout(device,setLayout,null);free(pixels);free(scene);vkDestroyDevice(device,null);device=null;}if(instance!=null){if(debugMessenger!=0)vkDestroyDebugUtilsMessengerEXT(instance,debugMessenger,null);vkDestroyInstance(instance,null);instance=null;}if(debugCallback!=null){debugCallback.free();debugCallback=null;}}
}
