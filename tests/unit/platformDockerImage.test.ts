import { describe, expect, it } from "vitest";
import { isSafeDockerImageRef, isSafeDockerImageTarget } from "../../api/lib/platformDockerImage.js";

describe("platformDockerImage", () => {
  it("accepts public names, registry paths, and tags", () => {
    expect(isSafeDockerImageRef("hello-world")).toBe(true);
    expect(isSafeDockerImageRef("hello-world:latest")).toBe(true);
    expect(isSafeDockerImageRef("dgtlmoon/changedetection.io:latest")).toBe(true);
    expect(isSafeDockerImageRef("ghcr.io/gethomepage/homepage:latest")).toBe(true);
  });

  it("rejects whitespace and shell metacharacters", () => {
    expect(isSafeDockerImageRef("hello world")).toBe(false);
    expect(isSafeDockerImageRef("hello-world;rm")).toBe(false);
    expect(isSafeDockerImageRef("hello-world$(id)")).toBe(false);
    expect(isSafeDockerImageRef(" hello-world")).toBe(false);
  });

  it("accepts docker image ids for remove", () => {
    expect(isSafeDockerImageTarget("a6d0b8344ea8")).toBe(true);
    expect(isSafeDockerImageTarget("sha256:" + "a".repeat(64))).toBe(true);
    expect(isSafeDockerImageTarget("not an image")).toBe(false);
  });
});
