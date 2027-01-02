/**
 * S8 — estado de tabla en URL para las dos tablas de Pagos: la de productos usa
 * las claves base y la de recargas el prefijo `rt.` para no pisarse; la ventana
 * (`days`/`from`/`to`) se conserva.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  parseTableSearchParams,
  serializeTableSearchParams,
  type TableUrlState,
} from "../../src/features/admin/lib/table-search-params.ts";

const EMPTY: TableUrlState = {
  q: "",
  page: 1,
  sort: null,
  dir: "asc",
  facets: {},
  cols: null,
};

test("prefijo rt: parse y serialize no se mezclan con las claves sin prefijo", () => {
  const products: TableUrlState = {
    q: "netflix",
    page: 2,
    sort: "revenueBob",
    dir: "desc",
    facets: { cost: ["has"] },
    cols: ["productTitle", "revenueBob"],
  };
  const topups: TableUrlState = {
    q: "ABCDE",
    page: 3,
    sort: "amountBob",
    dir: "desc",
    facets: { status: ["confirmed", "late_confirmed"] },
    cols: ["noteCode", "amountBob"],
  };

  const base = new URLSearchParams("days=30&from=2027-01-01&to=2027-01-31");
  const withProducts = serializeTableSearchParams(products, base, "");
  const both = serializeTableSearchParams(topups, withProducts, "rt");

  assert.equal(both.get("days"), "30");
  assert.equal(both.get("from"), "2027-01-01");
  assert.equal(both.get("to"), "2027-01-31");
  assert.equal(both.get("q"), "netflix");
  assert.equal(both.get("page"), "2");
  assert.equal(both.get("rt.q"), "ABCDE");
  assert.equal(both.get("rt.page"), "3");
  assert.equal(both.get("rt.sort"), "amountBob");
  assert.equal(both.get("rt.dir"), "desc");
  assert.equal(both.get("rt.f.status"), "confirmed,late_confirmed");
  assert.equal(both.get("rt.cols"), "noteCode,amountBob");
  assert.equal(both.get("f.cost"), "has");

  const decodedProducts = parseTableSearchParams(both, "");
  assert.equal(decodedProducts.q, "netflix");
  assert.equal(decodedProducts.page, 2);
  assert.equal(decodedProducts.sort, "revenueBob");
  assert.equal(decodedProducts.dir, "desc");
  assert.deepEqual(decodedProducts.facets, { cost: ["has"] });
  assert.deepEqual(decodedProducts.cols, ["productTitle", "revenueBob"]);

  const decodedTopups = parseTableSearchParams(both, "rt");
  assert.equal(decodedTopups.q, "ABCDE");
  assert.equal(decodedTopups.page, 3);
  assert.equal(decodedTopups.sort, "amountBob");
  assert.equal(decodedTopups.dir, "desc");
  assert.deepEqual(decodedTopups.facets, {
    status: ["confirmed", "late_confirmed"],
  });
  assert.deepEqual(decodedTopups.cols, ["noteCode", "amountBob"]);
});

test("serializar valores por defecto con prefijo rt no ensucia la URL", () => {
  const params = serializeTableSearchParams(
    EMPTY,
    new URLSearchParams("days=7&rt.q=viejo&rt.page=5&rt.f.status=confirmed"),
    "rt",
  );
  assert.equal(params.toString(), "days=7");
});
