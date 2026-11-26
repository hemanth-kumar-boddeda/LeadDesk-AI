import { DemoTheater } from "@/components/demo/demo-theater";
import { bookedFixture } from "@/lib/demo/initial";
import { clinicNow } from "@/lib/domain/time";
import { readDb } from "@/lib/server/db";
import { demoSnapshot } from "@/lib/server/snapshot";

export const dynamic = "force-dynamic";

export default async function DemoPage({
  searchParams,
}: {
  searchParams: Promise<{ fixture?: string }>;
}) {
  const { fixture } = await searchParams;
  // ?fixture=booked previews the finished journey in development only.
  if (process.env.NODE_ENV !== "production" && fixture === "booked")
    return <DemoTheater initial={bookedFixture(clinicNow())} />;
  return <DemoTheater initial={await demoSnapshot(await readDb())} />;
}
