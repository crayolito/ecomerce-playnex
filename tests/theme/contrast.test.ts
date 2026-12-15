import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CONTRAST_TEXT_PAIRS,
  CONTRAST_UI_PAIRS,
  contrastRatio,
  evaluateContrast,
  ratio2,
  relativeLuminance,
  srgbLinear,
} from "../../src/lib/theme/contrast.ts";
import { THEME_DEFAULTS } from "../../src/lib/theme/tokens.ts";

test("B2: WCAG 2.x sRGB — blanco/negro y luminancias base", () => {
  assert.equal(srgbLinear(0), 0);
  assert.equal(srgbLinear(1), 1);
  assert.ok(Math.abs(relativeLuminance("#FFFFFF") - 1) < 1e-12);
  assert.ok(Math.abs(relativeLuminance("#000000") - 0) < 1e-12);
  assert.equal(ratio2(contrastRatio("#FFFFFF", "#000000")), 21);
  assert.equal(ratio2(contrastRatio("#0B0F19", "#FFFFFF")), 19.15);
  assert.equal(ratio2(4.5013), 4.5);
  assert.equal(ratio2(4.4949), 4.49);
});

test("B2: 14 pares de texto + 2 UI con umbrales 4.5 y 3.0", () => {
  assert.equal(CONTRAST_TEXT_PAIRS.length, 14);
  assert.equal(CONTRAST_UI_PAIRS.length, 2);
  assert.ok(CONTRAST_TEXT_PAIRS.every((pair) => pair.threshold === 4.5));
  assert.ok(CONTRAST_UI_PAIRS.every((pair) => pair.threshold === 3));
  assert.ok(CONTRAST_TEXT_PAIRS.some((pair) => pair.id === "action-text/bg"));
  assert.ok(CONTRAST_TEXT_PAIRS.some((pair) => pair.id === "action-text/surface"));
  assert.deepEqual(
    CONTRAST_UI_PAIRS.map((pair) => pair.id),
    ["action/bg", "action/surface"],
  );
});

test("B2/AC-7: ratios del default con action-text #2782f1 (14/14 + 2/2)", () => {
  const evaluation = evaluateContrast(THEME_DEFAULTS.colors, "#2782f1");
  assert.equal(evaluation.ok, true);
  assert.equal(evaluation.textPassed, 14);
  assert.equal(evaluation.textTotal, 14);
  assert.equal(evaluation.uiPassed, 2);
  assert.equal(evaluation.uiTotal, 2);
  const textRatios = evaluation.text.map((result) => result.ratio);
  assert.deepEqual(textRatios, [
    19.15,
    17.03,
    8.21,
    7.3,
    5.17,
    14.56,
    5.06,
    4.5,
    9.96,
    8.86,
    11.47,
    10.2,
    6.92,
    6.16,
  ]);
  assert.deepEqual(
    evaluation.ui.map((result) => result.ratio),
    [3.71, 3.3],
  );
  assert.deepEqual(evaluation.failures, {});
  const surfacePair = evaluation.text.find(
    (result) => result.pair === "action-text/surface",
  );
  assert.ok(surfacePair);
  assert.equal(surfacePair.ratio, 4.5);
  assert.equal(surfacePair.pass, true);
  assert.ok(contrastRatio("#2782f1", THEME_DEFAULTS.colors.surface) > 4.5);
});

test("B2/AC-5: bordes falsables 4.50 pasa / 4.49 falla (texto) y 3.00 / 2.99 (UI)", () => {
  const passText = {
    ...THEME_DEFAULTS.colors,
    text: "#008989",
  };
  const evaluatedPass = evaluateContrast(passText, "#2782f1");
  const passedPair = evaluatedPass.text.find((result) => result.pair === "text/bg");
  assert.equal(passedPair?.ratio, 4.5);
  assert.equal(passedPair?.pass, true);

  const failText = {
    ...THEME_DEFAULTS.colors,
    text: "#767c78",
  };
  const evaluatedFail = evaluateContrast(failText, "#2782f1");
  const failedPair = evaluatedFail.text.find((result) => result.pair === "text/bg");
  assert.equal(failedPair?.ratio, 4.49);
  assert.equal(failedPair?.pass, false);
  assert.deepEqual(evaluatedFail.failures["text/bg"], ["CONTRAST"]);

  const passUi = {
    ...THEME_DEFAULTS.colors,
    action: "#076f07",
  };
  const evaluatedUiPass = evaluateContrast(passUi, "#2782f1");
  const uiPass = evaluatedUiPass.ui.find((result) => result.pair === "action/bg");
  assert.equal(uiPass?.ratio, 3);
  assert.equal(uiPass?.pass, true);

  const failUi = {
    ...THEME_DEFAULTS.colors,
    action: "#006f00",
  };
  const evaluatedUiFail = evaluateContrast(failUi, "#2782f1");
  const uiFail = evaluatedUiFail.ui.find((result) => result.pair === "action/bg");
  assert.equal(uiFail?.ratio, 2.99);
  assert.equal(uiFail?.pass, false);
  assert.deepEqual(evaluatedUiFail.failures["action/bg"], ["CONTRAST"]);
});

test("B2: devuelve TODOS los fallos y actionText null falla ambos pares action-text", () => {
  const bad = {
    ...THEME_DEFAULTS.colors,
    success: "#101010",
    warning: "#101010",
    danger: "#101010",
  };
  const evaluation = evaluateContrast(bad, "#2782f1");
  assert.equal(evaluation.ok, false);
  assert.equal(evaluation.failures["success/bg"]?.[0], "CONTRAST");
  assert.equal(evaluation.failures["success/surface"]?.[0], "CONTRAST");
  assert.equal(evaluation.failures["warning/bg"]?.[0], "CONTRAST");
  assert.equal(evaluation.failures["warning/surface"]?.[0], "CONTRAST");
  assert.equal(evaluation.failures["danger/bg"]?.[0], "CONTRAST");
  assert.equal(evaluation.failures["danger/surface"]?.[0], "CONTRAST");

  const noActionText = evaluateContrast(THEME_DEFAULTS.colors, null);
  assert.equal(noActionText.ok, false);
  assert.deepEqual(noActionText.failures["action-text/bg"], ["CONTRAST"]);
  assert.deepEqual(noActionText.failures["action-text/surface"], ["CONTRAST"]);
  const nullPair = noActionText.text.find(
    (result) => result.pair === "action-text/bg",
  );
  assert.equal(nullPair?.ratio, null);
  assert.equal(nullPair?.pass, false);
});
