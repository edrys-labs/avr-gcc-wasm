#include <Servo.h>
#include "adc.h"

const int analogPin = A0;
const int servoPin = 9;

float calculate_dist_cm(float value){
    // Aufgabe 2: Bilden Sie die digitale Spannungsrepräsentation
    //            auf einen Abstandswert ab
    // TODO
    return value;
}

void make_scan(int start, int end, int step){
    // Aufgabe 0: Übernehmen Sie Zeile 38 - 48 und 51 - 61
    //            in eine Funktion
    // TODO
    //
    // Aufgabe 1: Ersetzen Sie analogRead() durch adc_read()
    //            aus Ihrem ADC-Treiber (adc.cpp)
}

void setup() {
    pinMode(analogPin, INPUT);
    pinMode(servoPin, OUTPUT);

    Serial.begin(9600);
    delay(1000);

    Servo myservo;
    myservo.attach(servoPin);

    float val_v = 0;
    float val_cm = 0;

    // Scan right
    int pos = 0;
    for (pos = 0; pos <= 180; pos += 1) {
    myservo.write(pos);
    delay(15);
    val_v = analogRead(analogPin);
    val_cm = calculate_dist_cm(val_v);

    Serial.print("position:");
    Serial.print(pos);
    Serial.print(",distance:");
    Serial.println(val_cm);
    }

    // Scan left
    for (pos = 180; pos >= 0; pos -= 1) {
    myservo.write(pos);
    delay(15);
    val_v = analogRead(analogPin);
    val_cm = calculate_dist_cm(val_v);

    Serial.print("position:");
    Serial.print(pos);
    Serial.print(",distance:");
    Serial.println(val_cm);
    }
}

void loop(){
}