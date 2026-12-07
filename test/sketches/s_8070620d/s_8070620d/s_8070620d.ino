#define BUTTON_PIN 2 // Der Pin, an dem der Taster angeschlossen ist 
#define LED_PIN 13   // Die eingebaute LED 

volatile bool ledState = false;     // Variable zur Steuerung der LED
unsigned long lastInterruptTime = 0; // Speichert den letzten Interrupt-Zeitpunkt

void setup() {
  pinMode(LED_PIN, OUTPUT);           // LED-Pin konfigurieren
  pinMode(BUTTON_PIN, INPUT);         // Taster-Pin ohne Pullup konfigurieren (Fehler: kein Pullup-Widerstand)

  attachInterrupt(BUTTON_PIN, toggleLED, FALLING); // Fehler: falsche Funktion Argumente

  Serial.begin(9600);

  digitalWrite(LED_PIN, HIGH);        // LED initial eingeschaltet (Fehler: sollte LOW sein)
}

void loop() {
  if (ledState) {                     // Fehler: Kontrolliert LED-Zustand außerhalb des Interrupts
    digitalWrite(LED_PIN, HIGH);
  } else {
    digitalWrite(LED_PIN, LOW);
  }
}

// Interrupt-Service-Routine (ISR) ohne Entprellung
void toggleLED() {
    ledState = !ledState;               // Zustand der LED umschalten
    digitalWrite(LED_PIN, ledState);    // LED ein- oder ausschalten
    Serial.print("LED: ");
    if (ledState) {
      Serial.println("ON");
    } else {
      Serial.println("OFF");
    }
    lastInterruptTime = millis();       // Fehler: Entprell-Logik fehlt
}
