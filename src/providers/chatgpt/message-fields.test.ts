// Checks the shared reading of one ChatGPT message part.

import { describe, expect, test } from "vitest";
import { isImageAssetPart } from "./message-fields.ts";

describe("isImageAssetPart", () => {
  test("accepts only an object whose content_type is an image pointer", () => {
    expect(
      isImageAssetPart({
        content_type: "image_asset_pointer",
        asset_pointer: "sediment://file_1",
      }),
    ).toBe(true);
    expect(isImageAssetPart({ content_type: "text" })).toBe(false);
    expect(isImageAssetPart("image_asset_pointer")).toBe(false);
    expect(isImageAssetPart(["image_asset_pointer"])).toBe(false);
    expect(isImageAssetPart(null)).toBe(false);
  });
});
