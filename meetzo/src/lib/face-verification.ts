"use client";

type FaceApiModule = typeof import("face-api.js");

type VerificationResult = {
  success: boolean;
  message: string;
  matchedFrames: number;
  bestDistance: number | null;
  distances: number[];
};

let modelsPromise: Promise<FaceApiModule> | null = null;

function waitForImageLoad(image: HTMLImageElement) {
  return new Promise<void>((resolve, reject) => {
    image.onload = () => resolve();
    image.onerror = () => reject(new Error("The uploaded photo could not be read."));
  });
}

function waitForVideoEvent(video: HTMLVideoElement, eventName: "loadedmetadata" | "seeked" | "canplay") {
  return new Promise<void>((resolve) => {
    video.addEventListener(eventName, () => resolve(), { once: true });
  });
}

async function loadFaceApi() {
  if (!modelsPromise) {
    modelsPromise = (async () => {
      const faceapi = await import("face-api.js");

      await Promise.all([
        faceapi.nets.tinyFaceDetector.loadFromUri("/models/tiny_face_detector"),
        faceapi.nets.faceLandmark68TinyNet.loadFromUri("/models/face_landmark_68_tiny"),
        faceapi.nets.faceRecognitionNet.loadFromUri("/models/face_recognition"),
      ]);

      return faceapi;
    })();
  }

  return modelsPromise;
}

async function imageFromFile(file: File) {
  const url = URL.createObjectURL(file);

  try {
    const image = new Image();
    image.src = url;
    await waitForImageLoad(image);
    return image;
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function descriptorFromSource(
  faceapi: FaceApiModule,
  source: HTMLImageElement | HTMLCanvasElement | HTMLVideoElement,
) {
  const detection = await faceapi
    .detectSingleFace(source, new faceapi.TinyFaceDetectorOptions({ inputSize: 416, scoreThreshold: 0.45 }))
    .withFaceLandmarks(true)
    .withFaceDescriptor();

  return detection?.descriptor ?? null;
}

async function extractVideoFrames(videoBlob: Blob, frameCount = 4) {
  const url = URL.createObjectURL(videoBlob);

  try {
    const video = document.createElement("video");
    video.src = url;
    video.muted = true;
    video.playsInline = true;

    await waitForVideoEvent(video, "loadedmetadata");
    await waitForVideoEvent(video, "canplay");

    const duration = Number.isFinite(video.duration) ? video.duration : 0;

    if (duration < 1.5) {
      throw new Error("Please record at least a 2 second live clip.");
    }

    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const context = canvas.getContext("2d");

    if (!context) {
      throw new Error("Canvas is not available for verification analysis.");
    }

    const frames: HTMLCanvasElement[] = [];

    for (let index = 1; index <= frameCount; index += 1) {
      const targetTime = Math.min(duration - 0.15, (duration * index) / (frameCount + 1));

      await new Promise<void>((resolve) => {
        video.addEventListener("seeked", () => resolve(), { once: true });
        video.currentTime = targetTime;
      });

      const frameCanvas = document.createElement("canvas");
      frameCanvas.width = canvas.width;
      frameCanvas.height = canvas.height;
      const frameContext = frameCanvas.getContext("2d");

      if (!frameContext) {
        continue;
      }

      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      frameContext.drawImage(canvas, 0, 0);
      frames.push(frameCanvas);
    }

    return frames;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function verifyUploadedIdentity(photoFile: File, liveVideoBlob: Blob): Promise<VerificationResult> {
  const faceapi = await loadFaceApi();
  const uploadedImage = await imageFromFile(photoFile);
  const uploadedDescriptor = await descriptorFromSource(faceapi, uploadedImage);

  if (!uploadedDescriptor) {
    return {
      success: false,
      message: "A clear single face was not detected in the uploaded photo.",
      matchedFrames: 0,
      bestDistance: null,
      distances: [],
    };
  }

  const frames = await extractVideoFrames(liveVideoBlob);
  const distances: number[] = [];

  for (const frame of frames) {
    const frameDescriptor = await descriptorFromSource(faceapi, frame);

    if (!frameDescriptor) {
      continue;
    }

    distances.push(faceapi.euclideanDistance(uploadedDescriptor, frameDescriptor));
  }

  if (distances.length === 0) {
    return {
      success: false,
      message: "We could not detect the same face in the live camera clip.",
      matchedFrames: 0,
      bestDistance: null,
      distances: [],
    };
  }

  const bestDistance = Math.min(...distances);
  const matchedFrames = distances.filter((distance) => distance <= 0.52).length;
  const success = matchedFrames >= 2 && bestDistance <= 0.52;

  return {
    success,
    matchedFrames,
    bestDistance,
    distances,
    message: success
      ? "Local face match completed successfully."
      : "The live camera clip did not confidently match the uploaded photo. Try again with better lighting and keep your face centered.",
  };
}
