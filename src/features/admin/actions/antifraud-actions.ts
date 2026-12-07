"use server";

import { adminDeps } from "../data/admin-runtime";
import { fraudAdminCommands } from "../../antifraud/admin/commands";

export async function readFraudSettingsAction() {
  return fraudAdminCommands(adminDeps()).readSettings();
}

export async function updateFraudSettingsAction(raw: unknown) {
  return fraudAdminCommands(adminDeps()).updateSettings(raw);
}

export async function listFraudQueueAction() {
  return fraudAdminCommands(adminDeps()).listQueue();
}

export async function approveFraudHoldAction(raw: unknown) {
  return fraudAdminCommands(adminDeps()).approve(raw);
}

export async function rejectFraudHoldAction(raw: unknown) {
  return fraudAdminCommands(adminDeps()).reject(raw);
}
