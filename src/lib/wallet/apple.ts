import "server-only";

import { BRAND_NAME } from "@/lib/brand";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";
import type { LoyaltyCard } from "@/lib/loyalty-card";
import { createLoyaltyCardToken } from "@/lib/loyalty-card";
import { decodeBase64Secret, getWalletConfiguration } from "./config";

export async function createAppleWalletPass(params: {
  card: LoyaltyCard;
  customerName: string;
  pointsBalance: number;
}) {
  if (!getWalletConfiguration().apple) throw new Error("Apple Wallet is not configured.");
  const { PKPass } = await import("passkit-generator");
  const mark = await readFile(join(process.cwd(), "src/app/icon.svg"));
  const [icon1x, icon2x, logo1x, logo2x] = await Promise.all(
    [29, 58, 80, 160].map((size) => sharp(mark, { density: 216 }).resize(size, size).png().toBuffer())
  );
  const pass = new PKPass(
    {
      "icon.png": icon1x,
      "icon@2x.png": icon2x,
      "logo.png": logo1x,
      "logo@2x.png": logo2x
    },
    {
      wwdr: decodeBase64Secret("APPLE_WALLET_WWDR_CERT_BASE64"),
      signerCert: decodeBase64Secret("APPLE_WALLET_SIGNER_CERT_BASE64"),
      signerKey: decodeBase64Secret("APPLE_WALLET_SIGNER_KEY_BASE64"),
      signerKeyPassphrase: process.env.APPLE_WALLET_SIGNER_KEY_PASSPHRASE?.trim()
    },
    {
      formatVersion: 1,
      serialNumber: params.card.id,
      passTypeIdentifier: process.env.APPLE_WALLET_PASS_TYPE_ID!.trim(),
      teamIdentifier: process.env.APPLE_WALLET_TEAM_ID!.trim(),
      organizationName: BRAND_NAME,
      description: `Карта гостя ${BRAND_NAME}`,
      logoText: BRAND_NAME,
      backgroundColor: "rgb(17, 17, 20)",
      foregroundColor: "rgb(255, 255, 255)",
      labelColor: "rgb(112, 66, 211)",
      sharingProhibited: true
    }
  );
  pass.type = "storeCard";
  pass.primaryFields.push({ key: "balance", label: "БАЛЛЫ", value: Math.max(0, params.pointsBalance), numberStyle: "PKNumberStyleDecimal" });
  pass.secondaryFields.push({ key: "holder", label: "ГОСТЬ", value: params.customerName.slice(0, 40) });
  pass.auxiliaryFields.push({ key: "card", label: "КАРТА", value: params.card.publicCode });
  pass.backFields.push(
    { key: "about", label: "Карта гостя", value: `Покажите QR-код кассиру перед оплатой, чтобы заказ попал в ваш профиль ${BRAND_NAME}.` },
    { key: "security", label: "Безопасность", value: "QR идентифицирует карту, но не разрешает списание баллов и не открывает персональные данные." }
  );
  pass.setBarcodes({
    format: "PKBarcodeFormatQR",
    message: createLoyaltyCardToken(params.card),
    messageEncoding: "iso-8859-1",
    altText: params.card.publicCode
  });
  return pass.getAsBuffer();
}
