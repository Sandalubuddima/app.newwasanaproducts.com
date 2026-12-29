/** Fake people and punches for local development. Refuses to run anywhere but localhost. */
import "dotenv/config";
import { recordPunches } from "../src/server/attendance";
import { db } from "../src/server/db";
import { assertDemoAllowed } from "../src/services/demo-guard";
import { addDays, colomboDate, datesBetween, instantAt, toDbDate, weekday } from "../src/services/time";

const DAYS = 35;

const PEOPLE: [name: string, job: string, night: boolean][] = [
  ["Demo Nimal Perera", "Machine operator", false],
  ["Demo Kamala Silva", "Papadam packing", false],
  ["Demo Sunil Fernando", "Mixing", false],
  ["Demo Chandani Kumari", "Noodles packing", false],
  ["Demo Ruwan Jayasinghe", "Driver", false],
  ["Demo Malini Herath", "Papadam drying", false],
  ["Demo Ajith Bandara", "Store keeper", false],
  ["Demo Priyanka Dias", "Noodles packing", false],
  ["Demo Tharindu Gamage", "Night operator", true],
  ["Demo Lasantha Rathnayake", "Night operator", true],
];

// Fixed sequence, so every run gives the same data.
let seed = 7;
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const between = (min: number, max: number) => Math.round(min + random() * (max - min));

async function main() {
  assertDemoAllowed(process.env);
  if (await db.employee.count({ where: { NOT: { employeeNo: { startsWith: "DEMO-" } } } })) {
    throw new Error("Demo data is blocked: this database already has real employees.");
  }
  if (await db.punchEvent.count()) {
    console.log("Demo data is already here. Nothing was changed.");
    return;
  }

  const now = new Date();
  const today = colomboDate(now);
  const first = addDays(today, -DAYS);
  const common = { breakMinutes: 60, graceMinutes: 10, workingDays: [1, 2, 3, 4, 5, 6] };
  const day = await db.shift.create({ data: { ...common, name: "Demo day", startMinute: 480, endMinute: 1020 } });
  const night = await db.shift.create({ data: { ...common, name: "Demo night", startMinute: 1200, endMinute: 300 } });
  const gate = await db.device.create({ data: { serial: "DEMO-GATE", name: "Main gate" } });
  await db.device.create({
    data: { serial: "DEMO-STORE", name: "Packing area", lastSeenAt: new Date(now.getTime() - 3 * 3_600_000) },
  });
  await db.holiday.create({ data: { date: toDbDate(addDays(today, -12)), name: "Demo holiday" } });
  const papadam = await db.product.create({ data: { name: "Demo papadam 60g", unit: "packets" } });
  const noodles = await db.product.create({ data: { name: "Demo noodles 400g", unit: "packets" } });

  const events: { eventId: string; deviceUserId: string; punchedAt: Date }[] = [];
  for (const [index, [name, job, isNight]] of PEOPLE.entries()) {
    const deviceUserId = String(101 + index);
    const employee = await db.employee.create({
      data: {
        employeeNo: `DEMO-${String(index + 1).padStart(3, "0")}`,
        deviceUserId,
        name,
        job,
        joinDate: toDbDate(first),
        shiftId: isNight ? night.id : day.id,
      },
    });

    const [start, end] = isNight ? [1200, 1740] : [480, 1020];
    for (const date of datesBetween(first, today)) {
      const isOffDay = weekday(date) === 0 || date === addDays(today, -12);
      if (isOffDay ? random() > 0.1 : random() < 0.06) continue;
      const punch = (minute: number) => {
        const punchedAt = instantAt(date, minute);
        if (punchedAt <= now) events.push({ eventId: `demo-${events.length + 1}`, deviceUserId, punchedAt });
      };
      const inMinute = start + (random() < 0.15 ? between(12, 55) : between(-20, 8));
      punch(inMinute);
      if (random() < 0.1) punch(inMinute + 1);
      if (random() > 0.03) punch(end + (random() < 0.3 ? between(45, 180) : between(0, 6)));
    }

    if (index < 8) {
      for (const date of [addDays(today, -1), today]) {
        const targetQty = between(8, 20) * 50;
        await db.dailyTarget.create({
          data: {
            employeeId: employee.id,
            productId: index % 2 ? noodles.id : papadam.id,
            date: toDbDate(date),
            targetQty,
            completedQty: Math.round(targetQty * (0.4 + random() * 0.7)),
          },
        });
      }
    }
  }
  const outcomes = await recordPunches(gate.id, events, now);
  console.log(`Demo data added: ${PEOPLE.length} employees, ${outcomes.length} punches.`);
}

main()
  .catch((error: Error) => {
    console.error(error.message);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
