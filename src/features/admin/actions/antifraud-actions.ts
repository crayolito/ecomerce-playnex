"use server";

import { adminDeps } from "../data/admin-runtime";
import { fraudAdminCommands } from "../../antifraud/admin/commands";

export async function readFraudSettingsAction() {
  return fraudAdminCommands(adminDeps()).readSettings();
}

export async function listFraudQueueAction(raw?: unknown) {
  return fraudAdminCommands(adminDeps()).listQueuePage(raw);
}

export async function approveFraudHoldAction(raw: unknown) {
  return fraudAdminCommands(adminDeps()).approve(raw);
}

export async function rejectFraudHoldAction(raw: unknown) {
  return fraudAdminCommands(adminDeps()).reject(raw);
}

export async function listFraudTopupQueueAction(raw?: unknown) {
  return fraudAdminCommands(adminDeps()).listTopupQueue(raw);
}

export async function approveFraudTopupAction(raw: unknown) {
  return fraudAdminCommands(adminDeps()).approveTopup(raw);
}

export async function rejectFraudTopupAction(raw: unknown) {
  return fraudAdminCommands(adminDeps()).rejectTopup(raw);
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
