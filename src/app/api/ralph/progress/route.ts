import { NextRequest, NextResponse } from "next/server";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

interface PrdStory {
  id: string;
  title: string;
  passes: boolean;
}

interface PrdJson {
  project: string;
  description: string;
  userStories: PrdStory[];
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const projectPath = searchParams.get("path");

  if (!projectPath) {
    return NextResponse.json({ error: "缺少 path 参数" }, { status: 400 });
  }

  const prdPath = join(projectPath, "scripts", "ralph", "prd.json");

  try {
    const content = await readFile(prdPath, "utf-8");
    const prd: PrdJson = JSON.parse(content);

    const stories = prd.userStories.map((s) => ({
      id: s.id,
      title: s.title,
      passes: s.passes,
    }));

    const completed = stories.filter((s) => s.passes).length;

    return NextResponse.json({
      project: prd.project,
      description: prd.description,
      stories,
      completed,
      total: stories.length,
    });
  } catch {
    return NextResponse.json(
      { error: "无法读取或解析 prd.json" },
      { status: 500 }
    );
  }
}
