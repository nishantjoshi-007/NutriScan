import { logger } from "../logger";

describe("logger", () => {
  afterEach(() => jest.restoreAllMocks());

  test("error always reaches console.error", () => {
    const spy = jest.spyOn(console, "error").mockImplementation(() => {});
    logger.error("boom", { code: 1 });
    expect(spy).toHaveBeenCalledWith("boom", { code: 1 });
  });

  test("debug logs only in development", () => {
    const spy = jest.spyOn(console, "log").mockImplementation(() => {});
    logger.debug("hello");
    // jest-expo runs with __DEV__ = true, so debug is expected to log here.
    expect(spy).toHaveBeenCalledTimes(1);
  });
});
