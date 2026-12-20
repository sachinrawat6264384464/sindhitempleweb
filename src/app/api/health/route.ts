import { NextResponse } from "next/server";
import { query } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const [books] = await query<{ cnt: number }>("SELECT COUNT(*)::int AS cnt FROM books");
    const [categories] = await query<{ cnt: number }>("SELECT COUNT(*)::int AS cnt FROM categories");
    const [bhajans] = await query<{ cnt: number }>("SELECT COUNT(*)::int AS cnt FROM bhajans");

    return NextResponse.json({
      ok: true,
      database: "neon-postgres",
      counts: {
        books: books?.cnt ?? 0,
        categories: categories?.cnt ?? 0,
        bhajans: bhajans?.cnt ?? 0,
      },
    });
  } catch (error) {
    console.error("Database health check failed:", error);
    return NextResponse.json(
      { ok: false, error: "Database connection failed" },
      { status: 500 }
    );
  }
}
