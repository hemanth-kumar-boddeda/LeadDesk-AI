/** Customer side of the Reel scripts. Only the customer lines are scripted; the AI replies live. */
export const SCENARIOS = {
  booking: {
    label: "Quick booking",
    lines: [
      "Hi, do you have teeth cleaning tomorrow?",
      "4:30 PM works.",
      "Hemanth Kumar, 9876543210.",
    ],
  },
  hesitant: {
    label: "Hesitant customer",
    lines: [
      "Is teeth cleaning really ₹999? Feels expensive, and honestly last time it hurt a lot.",
      "Okay, that actually helps. Anything free tomorrow?",
      "4:30 PM works.",
      "Hemanth Kumar, 9876543210.",
    ],
  },
  telugu: {
    label: "Telugu caller",
    lines: [
      "నమస్కారం, రేపు టీత్ క్లీనింగ్‌కి అపాయింట్‌మెంట్ దొరుకుతుందా?",
      "సాయంత్రం 4:30 బాగుంటుంది.",
      "హేమంత్ కుమార్, 9876543210.",
    ],
  },
  hindi: {
    label: "Hindi caller",
    lines: [
      "नमस्ते, क्या कल टीथ क्लीनिंग के लिए अपॉइंटमेंट मिल सकता है?",
      "शाम 4:30 ठीक रहेगा।",
      "हेमंत कुमार, 9876543210।",
    ],
  },
} as const;

export type Scenario = keyof typeof SCENARIOS;

/** The original Reel script; kept for tests and older callers. */
export const CUSTOMER_SCRIPT = SCENARIOS.booking.lines;
