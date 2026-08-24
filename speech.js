// speech.js
// Thin wrapper around the browser SpeechRecognition API.

function createSpeechController({ onInterim, onFinal, onStateChange, onError }) {
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;

  if (!SpeechRecognition) {
    return {
      supported: false,
      start() {},
      stop() {},
    };
  }

  const recognition = new SpeechRecognition();
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.lang = "en-US";

  let finalTranscript = "";
  let listening = false;

  recognition.onresult = (event) => {
    let interim = "";
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const result = event.results[i];
      if (result.isFinal) {
        finalTranscript += result[0].transcript + " ";
        onFinal && onFinal(finalTranscript.trim());
      } else {
        interim += result[0].transcript;
      }
    }
    if (interim) onInterim && onInterim(finalTranscript + interim);
  };

  recognition.onerror = (event) => {
    onError && onError(event.error);
  };

  recognition.onend = () => {
    listening = false;
    onStateChange && onStateChange(false);
  };

  return {
    supported: true,
    start() {
      finalTranscript = "";
      try {
        recognition.start();
        listening = true;
        onStateChange && onStateChange(true);
      } catch (e) {
        onError && onError(String(e));
      }
    },
    stop() {
      recognition.stop();
      listening = false;
      onStateChange && onStateChange(false);
    },
    get listening() {
      return listening;
    },
  };
}
