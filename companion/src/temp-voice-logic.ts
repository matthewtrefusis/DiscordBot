import fs from "node:fs";

export function formatTempVoiceName(template: string, username: string): string {
  const cleanUser = username.trim() || "Member";
  const raw = template.replaceAll("{username}", cleanUser).trim();
  return (raw || `${cleanUser}'s VC`).slice(0, 100);
}

export function buildTempVoiceControlsPayload(
  ownerId: string,
  locked: boolean,
  userLimit: number,
) {
  const statusText = locked ? "Locked" : "Open";
  const limitText = userLimit > 0 ? String(userLimit) : "Unlimited";

  return {
    embeds: [
      {
        title: "Voice Channel Controls",
        description: `Room owner: <@${ownerId}> · Status: **${statusText}** · Limit: **${limitText}**`,
        color: locked ? 0xf59e0b : 0x6366f1,
        footer: { text: "Controls are restricted to the room owner and moderators." },
      },
    ],
    components: [
      {
        type: 1,
        components: [
          {
            type: 2,
            style: locked ? 3 : 2,
            label: locked ? "Unlock" : "Lock",
            emoji: { name: locked ? "🔓" : "🔒" },
            custom_id: `tvc:lock:${ownerId}`,
          },
          {
            type: 2,
            style: 1,
            label: "Rename",
            emoji: { name: "✏️" },
            custom_id: `tvc:rename:${ownerId}`,
          },
          {
            type: 2,
            style: 2,
            label: "User Limit",
            emoji: { name: "👥" },
            custom_id: `tvc:limit:${ownerId}`,
          },
          {
            type: 2,
            style: 4,
            label: "Kick Member",
            emoji: { name: "👢" },
            custom_id: `tvc:kick:${ownerId}`,
          },
        ],
      },
    ],
    allowedMentions: { parse: [] as const },
  };
}

export class TempVoiceStore {
  private readonly ids = new Set<string>();

  constructor(private readonly filePath = "/tmp/matthews-bot-temp-vcs.json") {
    this.load();
  }

  private load(): void {
    try {
      if (!fs.existsSync(this.filePath)) return;
      const raw = JSON.parse(fs.readFileSync(this.filePath, "utf8")) as unknown;
      if (Array.isArray(raw)) {
        for (const item of raw) {
          if (typeof item === "string" && /^\d{17,20}$/.test(item)) {
            this.ids.add(item);
          }
        }
      }
    } catch {
      // Ignore unreadable or corrupted temp tracking file
    }
  }

  private persist(): void {
    try {
      fs.writeFileSync(this.filePath, JSON.stringify([...this.ids]), "utf8");
    } catch {
      // Ignore filesystem errors; in-memory set remains authoritative
    }
  }

  has(channelId: string): boolean {
    return this.ids.has(channelId);
  }

  add(channelId: string): void {
    if (this.ids.has(channelId)) return;
    this.ids.add(channelId);
    this.persist();
  }

  delete(channelId: string): void {
    if (!this.ids.delete(channelId)) return;
    this.persist();
  }

  list(): string[] {
    return [...this.ids];
  }
}
