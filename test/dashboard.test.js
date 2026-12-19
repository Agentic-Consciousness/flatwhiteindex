import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  normaliseData,
  filterCafes,
  calculateHabit,
  priceBand,
} from "../public/dashboard-model.js";

const cafes = [
  {
    name: "Morning Cup",
    suburb: "Newtown",
    price: "4.50",
    lat: -33.9,
    lng: 151.1,
  },
  { name: "Another Cup", suburb: "Newtown", price: 5.5 },
  { name: "Corner Café", suburb: "Waterloo", price: 4.2 },
  { name: "Bad Observation", suburb: "Waterloo", price: -1 },
];
describe("Public survey model", () => {
  it("keeps ranking selections exact without narrowing free text search", () => {
    const rows = [
      { name: "Cafe A", suburb: "Bondi", price: 5 },
      { name: "Cafe B", suburb: "North Bondi", price: 4 },
      { name: "Bondi Roasters", suburb: "Sydney", price: 6 },
    ];
    assert.deepEqual(filterCafes(rows, { suburb: "Bondi" }), [rows[0]]);
    assert.deepEqual(filterCafes(rows, { suburb: "Bondi", budget: "5" }), []);
    assert.equal(filterCafes(rows, { query: "bondi" }).length, 3);
  });
  it("uses only published visible observations for every statistic", () => {
    const result = normaliseData({
      gems: cafes,
      avg_price: 99,
      prices_collected: 10000,
    });
    assert.equal(result.count, 3);
    assert.equal(result.avg, 4.73);
    assert.equal(result.median, 4.5);
    assert.equal(result.min, 4.2);
    assert.equal(result.max, 5.5);
    assert.deepEqual(
      result.suburbs.map((s) => [s.name, s.count, s.price]),
      [
        ["Waterloo", 1, 4.2],
        ["Newtown", 2, 5],
      ],
    );
  });
  it("handles empty and malformed observations without invented prices", () => {
    const result = normaliseData({
      gems: [
        ...cafes.slice(3),
        { name: "No suburb", price: 5 },
        { name: "NaN", suburb: "X", price: "no" },
      ],
    });
    assert.equal(result.count, 0);
    assert.equal(result.avg, null);
    assert.equal(result.min, null);
    assert.deepEqual(result.suburbs, []);
  });
  it("computes the middle of an even sample", () => {
    assert.equal(normaliseData({ gems: cafes.slice(0, 2) }).median, 5);
  });
  it("breaks tied suburb averages alphabetically", () => {
    const result = normaliseData({
      gems: [
        { name: "Z", suburb: "Zetland", price: 5 },
        { name: "A", suburb: "Ashfield", price: 5 },
      ],
    });
    assert.equal(result.suburbs[0].name, "Ashfield");
  });
});
describe("Café discovery", () => {
  const rows = normaliseData({ gems: cafes }).cafes;
  it("searches café names and suburbs, ignoring case and outer spaces", () => {
    assert.equal(
      filterCafes(rows, { query: " CORNER " })[0].name,
      "Corner Café",
    );
    assert.equal(filterCafes(rows, { query: "newtown" }).length, 2);
  });
  it("makes under-price filters exclusive at their boundary", () => {
    assert.deepEqual(
      filterCafes(rows, { budget: "4.5" }).map((c) => c.price),
      [4.2],
    );
    assert.deepEqual(
      filterCafes(rows, { budget: "5" }).map((c) => c.price),
      [4.2, 4.5],
    );
  });
  it("combines price and text filters and sorts without mutating the source", () => {
    assert.equal(
      filterCafes(rows, { query: "newtown", budget: "5", sort: "dear" }).length,
      1,
    );
    assert.deepEqual(
      filterCafes(rows, { sort: "dear" }).map((c) => c.price),
      [5.5, 4.5, 4.2],
    );
    assert.equal(rows[0].name, "Morning Cup");
    assert.equal(filterCafes(rows, { sort: "az" })[0].name, "Another Cup");
    assert.deepEqual(filterCafes(rows, { query: "not-a-suburb" }), []);
  });
});
describe("Coffee habit calculator", () => {
  it("uses the shown price, cups per week and 48 coffee weeks", () => {
    const result = calculateHabit(4.63, 5, 85000);
    assert.equal(result.weekly, 23.15);
    assert.equal(result.annual, 1111.2);
    assert.equal(calculateHabit(5, 5, 98800).minutes, 6);
    assert.equal(calculateHabit(4.63, 10, 85000).annual, result.annual * 2);
  });
  it("rejects invalid and missing prices or salaries", () => {
    for (const args of [
      [null, 5, 85000],
      [4.63, 5, ""],
      [4.63, 5, 0],
      [4.63, -1, 85000],
      [4.63, 50, 85000],
      [Infinity, 5, 1],
    ]) {
      assert.equal(calculateHabit(...args), null);
    }
  });
  it("labels prices relative to the actual survey average", () => {
    assert.equal(priceBand(4, 4.63).label, "Below average");
    assert.equal(priceBand(4.63, 4.63).label, "Around average");
    assert.equal(priceBand(5.5, 4.63).label, "Above average");
  });
});

describe("Crawlable public survey report", () => {
  const home = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
  const report = readFileSync(new URL("../public/sydney-coffee-price-report-2026.html", import.meta.url), "utf8");
  it("links the canonical report from the homepage hero", () => {
    const hero = home.match(/<section class="hero"[\s\S]*?<\/section>/)?.[0];
    assert.ok(hero);
    assert.match(hero, /href="\/sydney-coffee-price-report-2026"/);
  });
  it("explains survey statistics and limitations in static report HTML", () => {
    assert.match(report, /<h2>What is the average coffee price in Sydney\?<\/h2>/);
    assert.match(report, /not an average\s+of suburb averages/);
    assert.match(report, /Where can I find the cheapest flat white in Sydney\?/);
    assert.match(report, /The retrieval date is not the\s+date each café was called/);
    assert.match(report, /<noscript>[\s\S]*?numeric figures and suburb rankings require\s+JavaScript[\s\S]*?<\/noscript>/);
    for (const id of ["reportAverage", "reportMedian", "reportRange", "reportSample"]) {
      assert.match(report, new RegExp('id="' + id + '">—<'));
    }
  });
  it("describes the dataset without asserting unverified prices or dates", () => {
    const entities = [...report.matchAll(/<script type="application\/ld\+json">\s*([\s\S]*?)\s*<\/script>/g)].map((match) => JSON.parse(match[1]));
    const dataset = entities.find((entity) => entity["@type"] === "Dataset");
    assert.ok(dataset);
    assert.equal(dataset.url, "https://www.flatwhiteindex.com.au/sydney-coffee-price-report-2026");
    assert.equal(dataset.license, "https://creativecommons.org/licenses/by/4.0/");
    assert.equal(dataset.variableMeasured.unitText, "AUD");
    assert.equal(dataset.dateModified, undefined);
    assert.equal(dataset.temporalCoverage, undefined);
  });
});
