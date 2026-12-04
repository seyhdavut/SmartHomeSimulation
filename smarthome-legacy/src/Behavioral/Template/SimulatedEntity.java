package Behavioral.Template;

import Behavioral.Observer.SimulationObserver;

// TEMPLATE METHOD PATTERN
public abstract class SimulatedEntity implements SimulationObserver {
    
    protected String entityName;
    
    public SimulatedEntity(String name) {
        this.entityName = name;
    }

    @Override
    public void update(int hour, int minute, double outsideTemp, double sunlight) {
        
        processPhysics(outsideTemp, sunlight); // 1. Fiziksel Etki
        checkSensors();                        // 2. Sensör Kontrolü
        executeLogic();                        // 3. Karar Verme
    }

    // Alt sınıfların doldurması gereken boşluklar
    protected abstract void processPhysics(double outsideTemp, double sunlight);
    protected abstract void checkSensors();
    protected abstract void executeLogic();
}
