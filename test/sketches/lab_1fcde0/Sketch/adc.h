// Treiber für den Analog-Digital-Wandler (ADC) des ATmega328P
#ifndef ADC_H
#define ADC_H

#include <stdint.h>

// Konfiguriert den ADC: Referenzspannung und Takt
void adc_init();

// Misst die Spannung am Kanal channel (0-7 = A0-A7), Ergebnis 0-1023
uint16_t adc_read(uint8_t channel);

#endif