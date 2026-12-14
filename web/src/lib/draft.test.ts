import { expect, test } from "vitest";
import { readPayLines } from "./draft";

test("reads each person and the amount she said", () => {
  expect(readPayLines("Pay Juma 5000 and Neema 3000")).toEqual([
    { name: "Juma", amount: "5000" },
    { name: "Neema", amount: "3000" },
  ]);
});

test("keeps a comma inside the amount", () => {
  expect(readPayLines("pay juma 5,000")).toEqual([{ name: "juma", amount: "5000" }]);
});

test("keeps a two-word name", () => {
  expect(readPayLines("Mary Jane 1500")).toEqual([{ name: "Mary Jane", amount: "1500" }]);
});

test("a sentence with no amount is not a pay list", () => {
  expect(readPayLines("Please pay the team")).toEqual([]);
});
