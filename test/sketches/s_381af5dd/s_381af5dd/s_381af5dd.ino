void setup() {
  Serial.begin(9600);
}
void loop() {
  while (Serial.available() > 0) {
    String str = Serial.readString();
    str.trim(); // drop the line ending the Serial Monitor sends

    if (str.equals("send")) {
      Serial.println("identified");
    } else {
      Serial.println("unknown");
    }
  }
} 
