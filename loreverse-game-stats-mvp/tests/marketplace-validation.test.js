import test from "node:test";
import assert from "node:assert/strict";
import { listingInput, reportInput } from "../dist/marketplace-validation.js";

const validListing = {
  gameId: "valorant",
  title: "VALORANT аккаунт — 3 skin",
  description: "Аккаунтын rank, skin болон бусад мэдээллийг дэлгэрэнгүй тайлбарласан.",
  priceMnt: 150000,
  images: ["https://images.example.com/account.jpg"],
  contactUrl: "https://steamcommunity.com/profiles/76561198000000000"
};

test("accepts a valid marketplace listing", () => {
  const result = listingInput.safeParse(validListing);
  assert.equal(result.success, true);
});

test("rejects unknown game IDs", () => {
  assert.equal(listingInput.safeParse({...validListing, gameId:"unknown_game"}).success, false);
});

test("rejects invalid prices and overly short descriptions", () => {
  assert.equal(listingInput.safeParse({...validListing, priceMnt:0}).success, false);
  assert.equal(listingInput.safeParse({...validListing, priceMnt:500000001}).success, false);
  assert.equal(listingInput.safeParse({...validListing, description:"too short"}).success, false);
});

test("rejects non-HTTPS and excessive image URLs", () => {
  assert.equal(listingInput.safeParse({...validListing, images:["http://images.example.com/a.jpg"]}).success, false);
  assert.equal(listingInput.safeParse({...validListing, images:Array(6).fill("https://images.example.com/a.jpg")}).success, false);
});

test("restricts contact URLs to Steam Community", () => {
  assert.equal(listingInput.safeParse({...validListing, contactUrl:"https://evilsteamcommunity.com/profile"}).success, false);
});

test("validates report reason length", () => {
  assert.equal(reportInput.safeParse({reason:"Хуурамч зар байна"}).success, true);
  assert.equal(reportInput.safeParse({reason:"no"}).success, false);
});
