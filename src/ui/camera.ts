import decodeQR from 'qr/decode.js';

/** Bigger pictures take longer to read and don't show more of a code held up close. */
const PICTURE = 900;
const EVERY = 100;
const PATIENCE = 6_000;

const problems: Record<string, string> = {
  NotAllowedError: "The app isn't allowed to use the camera. You can change that in the phone's settings.",
};
const UNUSABLE = "This phone's camera can't be used here.";
const DARK = "The camera doesn't show a picture. Closing the app and opening it again can help.";

interface Watcher {
  onText: (text: string) => void;
  /** Says in words why the camera can't be used. */
  onProblem: (problem: string) => void;
}

/** Shows the back camera in `video` and reads every QR code it sees. Returns how to stop it. */
export function readCodes(video: HTMLVideoElement, { onText, onProblem }: Watcher): () => void {
  let stopped = false;
  let stream: MediaStream | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d', { willReadFrequently: true })!;

  const read = (): string | null => {
    const { videoWidth: width, videoHeight: height } = video;
    const side = Math.min(width, height);
    const size = Math.min(side, PICTURE);
    canvas.width = canvas.height = size;
    // The square in the middle, which is also what the screen shows.
    context.drawImage(video, (width - side) / 2, (height - side) / 2, side, side, 0, 0, size, size);
    try {
      return decodeQR(context.getImageData(0, 0, size, size));
    } catch {
      return null;
    }
  };

  const start = async () => {
    try {
      const wanted = { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } };
      stream = await navigator.mediaDevices.getUserMedia({ video: wanted });
      if (stopped) return stop();
      video.srcObject = stream;
      await video.play();
    } catch (error) {
      if (!stopped) onProblem(problems[(error as Error).name] ?? UNUSABLE);
      return;
    }
    const since = Date.now();
    const look = () => {
      if (stopped) return;
      const seen = video.videoWidth > 0;
      const text = seen ? read() : null;
      if (text) onText(text);
      if (!seen && Date.now() - since > PATIENCE) return onProblem(DARK);
      if (!stopped) timer = setTimeout(look, EVERY);
    };
    look();
  };

  function stop() {
    stopped = true;
    clearTimeout(timer);
    stream?.getTracks().forEach((track) => track.stop());
  }

  void start();
  return stop;
}
