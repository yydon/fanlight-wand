import test from "node:test";
import assert from "node:assert/strict";
import { hasAdGuard } from "../../public/src/app/content-filter.js";

const documentWith = (...sources) => ({ baseURI: "https://wand.test/", querySelectorAll: () =>
  sources.map(src => ({ getAttribute: () => src })) });

test("AdGuard detection matches the observed injection host, not arbitrary references", () => {
  assert.equal(hasAdGuard(documentWith("//local.adguard.org?x=1")), true);
  assert.equal(hasAdGuard(documentWith("https://LOCAL.ADGUARD.ORG/script.js")), true);
  for (const source of ["./adguard.js", "https://local.adguard.org.example.test/a", "https://example.test/?site=local.adguard.org", "http://["]) {
    assert.equal(hasAdGuard(documentWith(source)), false, source);
  }
  assert.equal(hasAdGuard(documentWith()), false);
});

test("detection lasts for this document but does not persist into a reload", () => {
  const document = documentWith("//local.adguard.org");
  assert.equal(hasAdGuard(document), true);
  document.querySelectorAll = () => [];
  assert.equal(hasAdGuard(document), true);
  assert.equal(hasAdGuard(documentWith()), false);
});
