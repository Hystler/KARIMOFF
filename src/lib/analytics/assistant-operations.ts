import "server-only";

import { getInventoryCards } from "@/lib/inventory";
import type { DatasetSpec, DatasetRows } from "./assistant-dataset";
import { getHallDashboard } from "./hall";
import { hallPercent } from "./hall-model";
import { loadLosses } from "./losses";
import { getRetentionDashboard } from "./retention";
import type { ReportInput } from "./workspace";

export const operations = {
  hall: {
    label: "Зал и бронирования",
    path: "/admin/analytics/hall",
    measures: {
      booked: {
        label: "Брони",
        unit: "count",
        formula: "Брони с началом в прошедшей части периода, включая отмены и неявки."
      },
      cancelled: { label: "Отменённые брони", unit: "count", formula: "Отмены по дате начала брони." },
      noShows: {
        label: "Неявки по броням",
        unit: "count",
        formula: "Брони со статусом неявки по дате начала."
      },
      noShowRate: {
        label: "Доля неявок",
        unit: "percent",
        formula: "Неявки / все брони с началом в периоде × 100."
      },
      visits: {
        label: "Визиты в зал",
        unit: "count",
        formula: "Посадки компаний в периоде, включая визиты без брони."
      },
      guests: {
        label: "Гости в зале",
        unit: "count",
        formula: "Сумма фактически пришедших гостей по посадкам в периоде."
      },
      walkIns: { label: "Визиты без брони", unit: "count", formula: "Посадки компаний с улицы в периоде." },
      averageParty: {
        label: "Средний размер компании",
        unit: "number",
        formula: "Гости зала / визиты в зал."
      },
      averageDurationMinutes: {
        label: "Средняя длительность визита",
        unit: "minutes",
        formula: "Сумма минут от посадки до ухода / завершённые визиты с посадкой в периоде."
      },
      seatFill: {
        label: "Загрузка зала",
        unit: "percent",
        formula: "Занятые госте-часы / доступные место-часы в рабочее время × 100."
      },
      turnsPerTableDay: {
        label: "Оборот стола за день",
        unit: "number",
        formula: "Посадки за действующими столами / доступные столо-дни."
      },
      linkedRevenue: {
        label: "Выручка по визитам в зал",
        unit: "rub",
        formula: "Чистая выручка по привязанным до конца периода оплатам для посадок в периоде."
      },
      revenuePerGuest: {
        label: "Выручка на гостя зала",
        unit: "rub",
        formula: "Выручка по визитам с чеками / гости этих визитов."
      },
      revpash: {
        label: "Выручка на доступный место-час (RevPASH)",
        unit: "rub",
        formula: "Чистая выручка привязанных чеков по дате оплаты / доступные место-часы."
      }
    }
  },
  guests: {
    label: "Гости и повторные визиты",
    path: "/admin/analytics/audience",
    measures: {
      activeGuests: {
        label: "Активные гости",
        unit: "count",
        formula: "Уникальные гости с идентифицированным заказом за период."
      },
      firstTimeGuests: {
        label: "Новые гости",
        unit: "count",
        formula: "Гости с первой известной покупкой в периоде."
      },
      returningGuests: {
        label: "Вернувшиеся гости",
        unit: "count",
        formula: "Активные гости с покупкой до начала периода."
      },
      returningShare: {
        label: "Доля вернувшихся гостей",
        unit: "percent",
        formula: "Вернувшиеся гости / активные гости × 100."
      },
      identifiedOrders: {
        label: "Заказы известных гостей",
        unit: "count",
        formula: "Заказы за период с идентификатором гостя."
      },
      knownGuests: {
        label: "Известные гости на конец периода",
        unit: "count",
        formula: "Уникальные гости за всю историю к концу периода."
      },
      repeatGuests: {
        label: "Гости с повторными покупками",
        unit: "count",
        formula: "Гости с двумя и более заказами за всю историю к концу периода."
      },
      lifetimeValue: {
        label: "Средняя выручка за жизнь гостя (LTV)",
        unit: "rub",
        formula: "Выручка известных гостей за всю историю / число этих гостей к концу периода."
      },
      retention7: {
        label: "Возврат за 7 дней",
        unit: "percent",
        formula: "Доля гостей со второй покупкой за 7 дней среди всех с полными 7 днями наблюдения."
      },
      retention30: {
        label: "Возврат за 30 дней",
        unit: "percent",
        formula: "Доля гостей со второй покупкой за 30 дней среди всех с полными 30 днями наблюдения."
      },
      retention60: {
        label: "Возврат за 60 дней",
        unit: "percent",
        formula: "Доля гостей со второй покупкой за 60 дней среди всех с полными 60 днями наблюдения."
      },
      retention90: {
        label: "Возврат за 90 дней",
        unit: "percent",
        formula: "Доля гостей со второй покупкой за 90 дней среди всех с полными 90 днями наблюдения."
      },
      atRisk: {
        label: "Гости в зоне риска",
        unit: "count",
        formula: "Гости с двумя и более покупками и перерывом 61–120 дней на конец периода."
      },
      sleeping: {
        label: "Спящие гости",
        unit: "count",
        formula: "Гости с двумя и более покупками и перерывом свыше 120 дней на конец периода."
      }
    }
  },
  losses: {
    label: "Потери",
    path: "/admin/analytics/losses",
    measures: {
      writeOffs: {
        label: "Списания со склада",
        unit: "rub",
        formula:
          "Количество списанного сырья × цена единицы на дату движения или текущая цена. Без продаж и производства."
      },
      shortages: {
        label: "Недостачи",
        unit: "rub",
        formula:
          "Сумма отрицательных корректировок по модулю × цена единицы на дату движения или текущая цена."
      },
      refunds: { label: "Сумма возвратов", unit: "rub", formula: "Сумма возвратов в учтённых операциях." },
      returned: {
        label: "Операции с возвратом",
        unit: "count",
        formula: "Число операций с суммой возврата больше нуля."
      },
      discounts: {
        label: "Известные скидки",
        unit: "rub",
        formula: "Сумма скидок в чеках с доступными данными о скидке."
      },
      discounted: {
        label: "Чеки со скидкой",
        unit: "count",
        formula: "Чеки с известной положительной скидкой."
      },
      absentGuests: {
        label: "Гости по броням с неявкой",
        unit: "count",
        formula: "Сумма заявленных гостей в бронях с неявкой по дате начала."
      },
      menuPauses: {
        label: "Скрытия блюд на сайте",
        unit: "count",
        formula: "Число интервалов скрытия блюд, пересекающих период."
      }
    }
  },
  stock: {
    label: "Склад",
    path: "/admin/inventory",
    period: "current",
    measures: {
      stockValue: {
        label: "Стоимость остатков",
        unit: "rub",
        formula: "Сумма текущих остатков по карточкам × цена единицы каждого ингредиента."
      },
      stockItems: {
        label: "Карточки на складе",
        unit: "count",
        formula: "Ингредиенты с заведённой складской карточкой."
      },
      lowStockItems: {
        label: "Позиции к пополнению",
        unit: "count",
        formula: "Карточки с остатком на уровне минимума или ниже, включая пустые."
      }
    }
  }
} satisfies Record<string, DatasetSpec>;

function network(values: DatasetRows["rows"][number]["values"], note?: string): DatasetRows {
  return { rows: [{ key: "all", name: "Все точки", values }], note };
}

export async function loadOperation(
  dataset: keyof typeof operations,
  input: ReportInput
): Promise<DatasetRows> {
  const { scope, filters } = input;
  if ((scope.role !== "owner" && scope.role !== "admin") || scope.locationIds !== null || filters.location) {
    return { rows: [], note: "Для отчёта нужен доступ ко всей сети." };
  }

  switch (dataset) {
    case "hall": {
      const hall = await getHallDashboard(input);
      return network(
        {
          booked: hall.booked,
          cancelled: hall.cancelled,
          noShows: hall.noShows,
          noShowRate: hallPercent(hall.noShows, hall.booked),
          visits: hall.visits,
          guests: hall.guests,
          walkIns: hall.walkIns,
          averageParty: hall.averageParty,
          averageDurationMinutes: hall.averageDurationMinutes,
          seatFill: hall.seatFill,
          turnsPerTableDay: hall.turnsPerTableDay,
          linkedRevenue: hall.linkedReceipts ? hall.linkedRevenue : null,
          revenuePerGuest: hall.revenuePerGuest,
          revpash: hall.revpash
        },
        "Брони считаются по времени начала, визиты по посадке. Выручка учитывает только привязанные чеки."
      );
    }
    case "guests": {
      const { summary, discounts, rates, risk } = await getRetentionDashboard(input);
      const retention = (days: number) => {
        const rate = rates.find((row) => row.days === days);
        return rate ? hallPercent(rate.returned, rate.eligible) : null;
      };
      return network(
        {
          activeGuests: summary.activeGuests,
          firstTimeGuests: summary.firstTimeGuests,
          returningGuests: summary.returningGuests,
          returningShare: hallPercent(summary.returningGuests, summary.activeGuests),
          identifiedOrders: discounts.periodIdentifiedOrders,
          knownGuests: summary.knownGuests,
          repeatGuests: summary.repeatGuests,
          lifetimeValue: summary.lifetimeValue,
          retention7: retention(7),
          retention30: retention(30),
          retention60: retention(60),
          retention90: retention(90),
          atRisk: risk.guests,
          sleeping: risk.sleeping
        },
        "Только идентифицированные покупки. Удержание и LTV учитывают всю доступную историю к концу периода."
      );
    }
    case "losses": {
      const { financial, stock, absent, pauses } = await loadLosses(input);
      const totals = financial.totals;
      const spent = (kind: string) => {
        if (!stock) return null;
        const items = stock.filter((row) => row.kind === kind);
        if (items.some((row) => row.value === null)) return null;
        return items.reduce((sum, row) => sum + row.value!, 0);
      };
      const note = stock?.some((row) => row.value === null)
        ? "Часть складских движений без цены. Для них нельзя рассчитать полную сумму."
        : stock?.some((row) => row.estimated)
          ? "Часть складских движений оценена по текущим ценам."
          : undefined;
      return network(
        {
          writeOffs: spent("write_off"),
          shortages: spent("correction"),
          refunds: totals.refunds,
          returned: totals.returned,
          discounts: totals.discountKnown ? totals.discounts : null,
          discounted: totals.discountKnown ? totals.discounted : null,
          absentGuests: absent.guests,
          menuPauses: pauses?.length ?? null
        },
        note
      );
    }
    case "stock": {
      const { cards, error, notConfigured } = await getInventoryCards();
      if (error || notConfigured) return { rows: [], note: "Остатки склада сейчас недоступны." };
      return network(
        {
          stockValue: cards.reduce((sum, card) => sum + card.stock_value, 0),
          stockItems: cards.filter((card) => card.item).length,
          lowStockItems: cards.filter((card) => card.status === "low" || card.status === "empty").length
        },
        "Текущие остатки общего склада сети."
      );
    }
  }
}
