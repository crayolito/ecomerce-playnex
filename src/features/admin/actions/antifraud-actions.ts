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

export async function listFraudBlockedListsAction() {
  return fraudAdminCommands(adminDeps()).listBlockedLists();
}

export async function addFraudBlockedIpAction(raw: unknown) {
  return fraudAdminCommands(adminDeps()).addBlockedIp(raw);
}

export async function removeFraudBlockedIpAction(raw: unknown) {
  return fraudAdminCommands(adminDeps()).removeBlockedIp(raw);
}

export async function addFraudBlockedDomainAction(raw: unknown) {
  return fraudAdminCommands(adminDeps()).addBlockedDomain(raw);
}

export async function removeFraudBlockedDomainAction(raw: unknown) {
  return fraudAdminCommands(adminDeps()).removeBlockedDomain(raw);
}
