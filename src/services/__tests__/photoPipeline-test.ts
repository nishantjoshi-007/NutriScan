import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { preparePhotoForModel, resizeFor } from "../photoPipeline";

/**
 * Fake of the SDK 57 object API (https://docs.expo.dev/versions/v57.0.0/sdk/imagemanipulator.md):
 * manipulate(source) → context; resize() chains; renderAsync() → ImageRef { width, height, saveAsync }.
 * The source size comes from `mockSourceSize`; a resize scales it like the native module would.
 */
const mockSourceSize = { width: 4032, height: 3024 };
const mockLog: string[] = [];
const mockDeleted: string[] = [];

type MockSize = { width: number | null; height: number | null };
interface MockRef {
  width: number;
  height: number;
  saveAsync: (o: { compress?: number; format?: string }) => Promise<{ uri: string; width: number; height: number }>;
}
type MockCtx = { resize: (s: MockSize) => MockCtx; renderAsync: () => Promise<MockRef> };

jest.mock("expo-image-manipulator", () => {
  const makeRef = (width: number, height: number, tag: string): MockRef => ({
    width,
    height,
    saveAsync: jest.fn(async (options: { compress?: number; format?: string }) => {
      mockLog.push(`save:${tag}:${options.format}:${options.compress}`);
      return { uri: `file:///cache/${tag}.jpg`, width, height };
    }),
  });
  return {
    __esModule: true,
    SaveFormat: { JPEG: "jpeg", PNG: "png", WEBP: "webp" },
    ImageManipulator: {
      manipulate: jest.fn((source: unknown) => {
        let size: MockSize | null = null;
        const ctx: MockCtx = {
          resize: jest.fn((s: MockSize): MockCtx => {
            size = s;
            return ctx;
          }),
          renderAsync: jest.fn(async () => {
            const src = typeof source === "string" ? mockSourceSize : (source as { width: number; height: number });
            if (!size) {
              mockLog.push(`render:${typeof source === "string" ? "original" : "ref"}`);
              return makeRef(src.width, src.height, "original");
            }
            const width = size.width ?? Math.round((src.width * (size.height as number)) / src.height);
            const height = size.height ?? Math.round((src.height * (size.width as number)) / src.width);
            mockLog.push(`render:resize:${width}x${height}`);
            return makeRef(width, height, "resized");
          }),
        };
        return ctx;
      }),
    },
  };
});

jest.mock("expo-file-system", () => ({
  __esModule: true,
  File: class {
    readonly uri: string;
    constructor(uri: string) {
      this.uri = uri;
    }
    async base64(): Promise<string> {
      return `b64(${this.uri})`;
    }
    delete(): void {
      mockDeleted.push(this.uri);
    }
  },
}));

beforeEach(() => {
  mockLog.length = 0;
  mockDeleted.length = 0;
  mockSourceSize.width = 4032;
  mockSourceSize.height = 3024;
  jest.clearAllMocks();
});

describe("resizeFor", () => {
  test("caps the long edge and never upscales", () => {
    expect(resizeFor(4032, 3024, 1536)).toEqual({ width: 1536, height: null });
    expect(resizeFor(3024, 4032, 1536)).toEqual({ width: null, height: 1536 });
    expect(resizeFor(1536, 1000, 1536)).toBeNull();
    expect(resizeFor(800, 600, 1536)).toBeNull();
    expect(resizeFor(0, 0, 1536)).toBeNull();
  });
});

describe("preparePhotoForModel", () => {
  test("a large landscape photo is resized to 1536 px wide, saved as JPEG 0.7, read, and the copy deleted", async () => {
    const out = await preparePhotoForModel("file:///camera/photo.jpg");
    expect(ImageManipulator.manipulate).toHaveBeenCalledWith("file:///camera/photo.jpg");
    expect(mockLog).toEqual(["render:original", "render:resize:1536x1152", `save:resized:${SaveFormat.JPEG}:0.7`]);
    expect(out).toEqual({
      base64: "b64(file:///cache/resized.jpg)",
      mimeType: "image/jpeg",
      width: 1536,
      height: 1152,
    });
    expect(mockDeleted).toEqual(["file:///cache/resized.jpg"]);
  });

  test("a portrait photo is limited by its height", async () => {
    mockSourceSize.width = 3024;
    mockSourceSize.height = 4032;
    const out = await preparePhotoForModel("file:///camera/portrait.jpg");
    expect(out.height).toBe(1536);
    expect(out.width).toBe(1152);
  });

  test("a small photo is only re-encoded, not upscaled", async () => {
    mockSourceSize.width = 1200;
    mockSourceSize.height = 900;
    const out = await preparePhotoForModel("file:///library/small.heic");
    expect(mockLog).toEqual(["render:original", "save:original:jpeg:0.7"]);
    expect(out).toMatchObject({ width: 1200, height: 900, mimeType: "image/jpeg" });
    expect(mockDeleted).toEqual(["file:///cache/original.jpg"]);
  });

  test("a failed delete of the temporary copy does not fail the call", async () => {
    const { File } = jest.requireMock("expo-file-system") as { File: { prototype: { delete: () => void } } };
    const spy = jest.spyOn(File.prototype, "delete").mockImplementation(() => {
      throw new Error("busy");
    });
    jest.spyOn(console, "warn").mockImplementation(() => {});
    await expect(preparePhotoForModel("file:///camera/photo.jpg")).resolves.toMatchObject({ width: 1536 });
    spy.mockRestore();
  });
});
