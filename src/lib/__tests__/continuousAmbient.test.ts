import { expect, test } from "bun:test";
import { createContinuousAmbientController, DEFAULT_AMBIENT } from "../continuousAmbient";

test("restores the remaining owner's ambient theme when the active route unmounts", () => {
  const themes: string[] = [];
  const controller = createContinuousAmbientController((theme) => themes.push(theme));
  const home = Symbol("home");
  const route = Symbol("route");

  controller.set(home, "home-theme");
  controller.set(route, "route-theme");
  controller.release(route);

  expect(themes).toEqual(["home-theme", "route-theme", "home-theme"]);
});

test("does not restore an inactive home owner after it is released", () => {
  const themes: string[] = [];
  const controller = createContinuousAmbientController((theme) => themes.push(theme));
  const home = Symbol("home");
  const route = Symbol("route");

  controller.set(home, "home-theme");
  controller.set(route, "route-theme");
  controller.release(home);
  controller.release(route);

  expect(themes).toEqual(["home-theme", "route-theme", "route-theme", DEFAULT_AMBIENT]);
});
