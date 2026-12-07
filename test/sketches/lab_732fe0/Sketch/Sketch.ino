#include <util/delay.h>
#include "adc.h"

void setup() {
    Serial.begin(9600);
    adc_init();
}

void loop() {
    uint16_t adc_value = adc_read(8); // Fehler: Kanal 8 ist der interne Temperatursensor, das Potentiometer hängt an A0
    float voltage = adc_value * (5.0 / 1023.0); // Fehlerhafte Berechnung mit falscher Referenzspannung

    Serial.print("Voltage: ");
    Serial.print(voltage, 2);
    Serial.println(" V");
    _delay_ms(500);
}