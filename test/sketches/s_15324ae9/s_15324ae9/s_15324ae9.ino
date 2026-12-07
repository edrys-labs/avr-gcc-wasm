const int buttonPin = 2;
bool buttonPressed = false;

void setup() {
  pinMode(buttonPin, INPUT);
  Serial.begin(9600);
}

void loop() {
  int buttonState = digitalRead(buttonPin);

  if (buttonState==HIGH && buttonPressed == false){
      buttonPressed = true;
      Serial.println("Button pressed");
  }
  if (buttonState==LOW && buttonPressed == true){
      buttonPressed = false;
      Serial.println("Button released");
  }
  delay(10);
}
