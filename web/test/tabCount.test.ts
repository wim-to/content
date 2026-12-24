import { expect, it } from "vitest";
import { tabCount } from "../src/lib/tabCount";

it("the number on Unread and To read", () => {
  expect(tabCount(0)).toBeNull();
  expect(tabCount(12)).toBe("12");
  expect(tabCount(999)).toBe("999");
  expect(tabCount(1000)).toBe("999+");
});
