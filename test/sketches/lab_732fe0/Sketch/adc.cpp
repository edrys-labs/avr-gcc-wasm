#include <avr/io.h>
#include "adc.h"

void adc_init() {
    // Fehlerhafte Konfiguration: falsche Referenzspannung
    ADMUX = (1 << REFS0); // Fehler: REFS0 allein wählt AVCC (5 V), gefordert ist die interne 1,1-V-Referenz

    // Fehlerhafte Prescaler-Einstellung: Taktfrequenz zu hoch
    ADCSRA = (1 << ADEN) | (1 << ADPS1); // Fehler: Prescaler 4, der ADC-Takt ist zu hoch (empfohlen: 50-200 kHz)
}

uint16_t adc_read(uint8_t channel) {
    // Fehlerhafte Kanalwahl: Die Maske 0xF8 löscht nur MUX2..0, Kanäle über 7 werden nicht abgefangen
    ADMUX = (ADMUX & 0xF8) | channel;

    ADCSRA |= (1 << ADSC); 
    while (!(ADCSRA & (1 << ADIF))); // Wartet auf falsches Flag
    return ADC; // Liefert ungenaue Werte
}