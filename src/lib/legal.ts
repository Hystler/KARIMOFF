import { BRAND_NAME } from "./brand";

export const LEGAL_VERSION = "2026-12-16.acore-v1";

export const LEGAL_CONTACTS = {
  operator: "Индивидуальный предприниматель Каримов Рустам Радикович",
  inn: "026824268433",
  ogrnip: "322028000033524",
  legalAddress: "453118, Республика Башкортостан, г. Стерлитамак, ул. Худайбердина, д. 139, кв. 140",
  actualAddress: "Московская область, г. Щёлково, микрорайон Потаповский, д. 1, к. 1, кв. 111",
  locationAddress: "Московская область, г. Щёлково, ул. Бахчиванджи, д. 5Б",
  supportPhone: "+7 968 556-43-48",
  supportEmail: "burger111@inbox.ru",
  legalEmail: "rustam.karimov.17@inbox.ru"
} as const;

export const CONSENT_LABELS = {
  personalData: "Я даю согласие на обработку персональных данных",
  marketing: `Хочу получать акции и предложения ${BRAND_NAME}`,
  offer: "Я принимаю условия публичной оферты",
  loyalty: `Хочу участвовать в ${BRAND_NAME} Bonus и принимаю правила программы`
} as const;
