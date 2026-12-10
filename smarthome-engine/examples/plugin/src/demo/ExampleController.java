package demo;
import smarthome.sdk.*;import smarthome.core.Model.*;
public final class ExampleController implements AutomationAlgorithm {
 public String name(){return "Example energy controller";}
 public void onStep(Snapshot s,CommandBuffer c){for(Device d:s.devices())if(d.kind()==Kind.AC&&!d.failed()){double error=s.room(d.room()).temperature()-d.target();boolean on=error>.4||(d.on()&&error>-.3);c.control(d.id(),on,Mode.COOL,d.target(),Math.max(.2,Math.min(1,error/2)));}}
}
