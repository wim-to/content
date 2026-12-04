import { describe, expect, it } from "vitest";
import { ListPlaces } from "../src/lib/listPlaces";

describe("ListPlaces", () => {
  it("starts at the top", () => {
    expect(new ListPlaces().top("feeds", "all")).toBe(0);
  });

  it("gives back where a place's list was", () => {
    const places = new ListPlaces();
    places.keep("feeds", "all", 1200);
    places.keep("saved", "toread", 300);
    expect(places.top("feeds", "all")).toBe(1200);
    expect(places.top("saved", "toread")).toBe(300);
  });

  it("starts another list in the same place at the top and forgets the old one", () => {
    const places = new ListPlaces();
    places.keep("feeds", "all", 1200);
    expect(places.top("feeds", "topic:news")).toBe(0);
    places.keep("feeds", "topic:news", 80);
    expect(places.top("feeds", "all")).toBe(0);
    expect(places.top("feeds", "topic:news")).toBe(80);
  });
});
