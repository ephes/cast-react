import { startPopups } from "@/popups";

const popups = () => Array.from(document.querySelectorAll("details"));

beforeEach(() => {
  document.body.innerHTML = `
    <details data-cr-popup open><summary>One</summary><a href="#x">inside</a></details>
    <details data-cr-popup><summary>Two</summary></details>
    <details open><summary>Ordinary</summary></details>
    <button>outside</button>`;
  startPopups();
});

it("closes on a click elsewhere, not on one inside", () => {
  document.querySelector("a")!.click();
  expect(popups()[0].open).toBe(true);
  document.querySelector("button")!.click();
  expect(popups()[0].open).toBe(false);
  expect(popups()[2].open).toBe(true);
});

it("closes when the keyboard moves on", () => {
  popups()[1].querySelector("summary")!.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
  expect(popups()[0].open).toBe(false);
});

it("stays open while a press inside moves the focus to the page around it, as in Safari", () => {
  const main = document.createElement("main");
  main.append(...document.body.childNodes);
  document.body.append(main);
  main.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
  expect(popups()[0].open).toBe(true);
});

it("closes on Escape and returns to its button", () => {
  document.querySelector("a")!.focus();
  popups()[0].open = true;
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  expect(popups()[0].open).toBe(false);
  expect(document.activeElement).toBe(popups()[0].querySelector("summary"));
});
