import { describe, expect, it } from "vitest";
import {
  buttonRows,
  chatKind,
  deleteBlob,
  describeAction,
  familyOf,
  groupKind,
  pendingActionId,
  pendingMessage,
  readBlob,
  RULE_FAMILIES,
  selfKind,
  storeBlob,
  withPendingChanges,
  type NewAction,
  type StoredFile,
} from "../src/actions";
import type { TelegramMessage } from "../src/types";

const CONTEXT = { chatTitle: "Family", botUsername: "family_bot" };
const BUTTONS = [[{ text: "Add milk", data: "add:1" }], [{ text: "Open", url: "https://www.ah.nl" }]];
const FILE: StoredFile = { filename: "shot.png", mediaType: "image/png", size: 4, sha256: "ab".repeat(32), chunks: 1 };

describe("rules", () => {
  it("keep sending text under the tag it always had", () => {
    expect(chatKind("send-message")).toEqual({ tag: "send-message", label: "Send Telegram messages" });
    expect(selfKind("send-message")).toEqual({ tag: "send-message", label: "Send Telegram messages to yourself" });
    expect(groupKind("send-message", { id: "-100", title: "Family" }))
      .toEqual({ tag: "send-message:chat:-100", label: "Send Telegram messages to Family" });
  });

  it("give pictures and files, edits, and reactions tags of their own", () => {
    expect(RULE_FAMILIES).toEqual([
      "send-message", "send-media", "update-message", "react-message", "send-poll", "send-location", "show-activity",
    ]);
    expect(chatKind("send-location")).toEqual({ tag: "send-location", label: "Send Telegram locations" });
    expect(selfKind("show-activity").label).toBe("Show the bot typing in your own chat");
    expect(groupKind("show-activity", { id: "-100", title: "Family" }))
      .toEqual({ tag: "show-activity:chat:-100", label: "Show the bot typing in Family" });
    expect(chatKind("send-poll")).toEqual({ tag: "send-poll", label: "Send and close Telegram polls" });
    expect(groupKind("send-poll", { id: "-100", title: "Family" }))
      .toEqual({ tag: "send-poll:chat:-100", label: "Send and close Telegram polls to Family" });
    expect(selfKind("send-media").label).toBe("Send Telegram pictures and files to yourself");
    expect(chatKind("update-message")).toEqual({ tag: "update-message", label: "Edit Telegram messages" });
    expect(chatKind("react-message")).toEqual({ tag: "react-message", label: "React to Telegram messages" });
    expect(selfKind("update-message").label).toBe("Edit Telegram messages in your own chat");
    expect(selfKind("react-message").label).toBe("React to Telegram messages in your own chat");
    expect(groupKind("update-message", { id: "-100", title: "Family" }))
      .toEqual({ tag: "update-message:chat:-100", label: "Edit Telegram messages in Family" });
    expect(groupKind("react-message", { id: "-100", title: "Family" }))
      .toEqual({ tag: "react-message:chat:-100", label: "React to Telegram messages in Family" });
  });

  it("put each action under one family, and deleting under none", () => {
    const family = (action: object) => familyOf({ chatId: "5", ...action } as NewAction);
    expect(family({ text: "hi", options: {} })).toBe("send-message");
    expect(family({ type: "text", text: "hi", options: {} })).toBe("send-message");
    expect(family({ type: "media", media: "photo", file: FILE, options: {} })).toBe("send-media");
    expect(family({ type: "edit", messageId: "7", text: "x", options: {} })).toBe("update-message");
    expect(family({ type: "buttons", messageId: "7", buttons: [] })).toBe("update-message");
    // A reaction is never approved by the rule for edits, nor an edit by the one for reactions.
    expect(family({ type: "react", messageId: "7", emoji: "👍" })).toBe("react-message");
    expect(family({ type: "delete", messageId: "7" })).toBeUndefined();
    // Polls have a rule of their own: none that existed before them covers one.
    expect(family({ type: "poll", poll: { question: "q", options: ["a", "b"], settings: {} } })).toBe("send-poll");
    expect(family({ type: "closePoll", messageId: "7" })).toBe("send-poll");
    expect(family({ type: "location", location: { latitude: 1, longitude: 2, options: {} } })).toBe("send-location");
    expect(family({ type: "activity", activity: "typing" })).toBe("show-activity");
  });
});

describe("approval descriptions", () => {
  it("list each button with what pressing it does", () => {
    expect(buttonRows(BUTTONS)).toEqual([
      'Row 1: [Add milk] reports "add:1"',
      "Row 2: [Open] opens https://www.ah.nl",
    ]);
    const description = describeAction(
      { type: "text", chatId: "5", text: "Order?", options: { buttons: BUTTONS } },
      { ...CONTEXT, kind: chatKind("send-message") });
    expect(description.fields?.at(-1)).toEqual({ label: "Buttons", kind: "list", items: buttonRows(BUTTONS) });
    expect(description).toMatchObject({ autoApprovable: true, actionKind: { tag: "send-message" } });
  });

  it("name a picture without claiming to have shown it", () => {
    const description = describeAction(
      { type: "media", chatId: "5", media: "photo", file: FILE, caption: "look", options: {} },
      { ...CONTEXT, kind: chatKind("send-media") });
    expect(description.title).toBe("Send a picture to Family on Telegram");
    expect(description.description).toContain("Its content is not shown here");
    expect(description.fields).toEqual([
      { label: "Chat", kind: "inline", value: "Family" },
      { label: "Picture", kind: "file", name: "shot.png", mediaType: "image/png", size: 4, sha256: FILE.sha256, origin: "agent" },
      { label: "Caption", kind: "text", value: "look" },
    ]);
    // Bytes the approver cannot read leave the description incomplete.
    expect(description.descriptionIsComplete).toBeUndefined();
    expect(description.actionKind).toEqual({ tag: "send-media", label: "Send Telegram pictures and files" });
  });

  it("show an edit against the message it changes", () => {
    const target: TelegramMessage = { id: "7", chatId: "5", sentAt: "", fromBot: true, text: "Order?" };
    const description = describeAction(
      { type: "edit", chatId: "5", messageId: "7", text: "Added milk", options: {} },
      { ...CONTEXT, kind: chatKind("update-message"), target });
    expect(description.fields).toEqual([
      { label: "Chat", kind: "inline", value: "Family" },
      { label: "Message", kind: "inline", value: "7" },
      { label: "Current text", kind: "text", value: "Order?" },
      { label: "New text", kind: "text", value: "Added milk" },
    ]);
    expect(description.descriptionIsComplete).toBe(true);
  });

  it("always leave a deletion to a person", () => {
    const description = describeAction({ type: "delete", chatId: "5", messageId: "7" }, { ...CONTEXT, kind: undefined });
    expect(description).toMatchObject({ title: "Delete a Telegram message in Family", autoApprovable: false });
    expect(description.actionKind).toBeUndefined();
  });

  it("say whose message a reaction is on", () => {
    const target: TelegramMessage = {
      id: "8", chatId: "5", sentAt: "", fromBot: false, text: "dinner at 7",
      from: { id: "5", name: "Ann", isBot: false },
    };
    const description = describeAction(
      { type: "react", chatId: "5", messageId: "8", emoji: "👍" }, { ...CONTEXT, kind: chatKind("react-message"), target });
    expect(description.actionKind).toEqual({ tag: "react-message", label: "React to Telegram messages" });
    expect(description.fields).toEqual([
      { label: "Chat", kind: "inline", value: "Family" },
      { label: "Reaction", kind: "inline", value: "👍" },
      { label: "Message", kind: "inline", value: "8" },
      { label: "From", kind: "inline", value: "Ann" },
      { label: "Its text", kind: "text", value: "dinner at 7" },
    ]);
  });
});

describe("queued actions in what is read", () => {
  const kept: TelegramMessage[] = [
    { id: "7", chatId: "5", sentAt: "", fromBot: true, text: "Order?", buttons: BUTTONS },
    { id: "6", chatId: "5", sentAt: "", fromBot: false, text: "hi" },
  ];

  it("read a waiting send as a message, and anything else as none", () => {
    expect(pendingMessage(3, { chatId: "5", text: "hi", options: { replyTo: "6" }, submittedAt: 0 })).toEqual({
      id: "pending-3", chatId: "5", sentAt: "1970-01-01T00:00:00.000Z", fromBot: true, text: "hi", replyTo: "6",
    });
    expect(pendingMessage(4, { type: "react", chatId: "5", messageId: "6", emoji: "👍", submittedAt: 0 })).toBeUndefined();
    expect(pendingActionId("pending-3")).toBe(3);
    expect(pendingActionId("3")).toBeUndefined();
    expect(pendingActionId("pending-0")).toBeUndefined();
  });

  it("apply edits, button changes and deletions in order, leaving the rest alone", () => {
    const edited = withPendingChanges(kept, [
      { type: "edit", chatId: "5", messageId: "7", text: "Added milk", options: {}, submittedAt: 1 },
    ]);
    expect(edited[0]).toEqual({ id: "7", chatId: "5", sentAt: "", fromBot: true, text: "Added milk" });
    expect(edited[1]).toBe(kept[1]);

    const rebuttoned = withPendingChanges(kept, [
      { type: "buttons", chatId: "5", messageId: "7", buttons: [[{ text: "Undo", data: "undo" }]], submittedAt: 1 },
    ]);
    expect(rebuttoned[0]).toMatchObject({ text: "Order?", buttons: [[{ text: "Undo", data: "undo" }]] });

    expect(withPendingChanges(kept, [
      { type: "delete", chatId: "5", messageId: "7", submittedAt: 1 },
      { type: "react", chatId: "5", messageId: "6", emoji: "👍", submittedAt: 2 },
      { type: "delete", chatId: "-100", messageId: "6", submittedAt: 3 },
    ])).toEqual([kept[1]]);
  });
});

describe("kept file bytes", () => {
  function memoryKv() {
    const map = new Map<string, unknown>();
    return {
      map,
      get: <T>(key: string) => map.get(key) as T | undefined,
      put: (key: string, value: unknown) => { map.set(key, value); },
      delete: (key: string) => map.delete(key),
    };
  }

  it("round-trip across chunks, and are gone once deleted", () => {
    const kv = memoryKv();
    const bytes = new Uint8Array(2 * 1024 * 1024 + 5).map((_, index) => index % 251);
    const chunks = storeBlob(kv, 9, bytes);
    expect(chunks).toBe(3);
    const file = { ...FILE, size: bytes.byteLength, chunks };
    const read = readBlob(kv, 9, file)!;
    // Compared by hand: a deep-equality check of two megabytes is slow enough to time out.
    expect(read.byteLength).toBe(bytes.byteLength);
    expect(read.every((byte, index) => byte === bytes[index])).toBe(true);
    // Another action's bytes are its own.
    expect(readBlob(kv, 10, file)).toBeUndefined();

    kv.delete("blob:9:1");
    expect(readBlob(kv, 9, file)).toBeUndefined();
    deleteBlob(kv, 9, chunks);
    expect(kv.map.size).toBe(0);
  });
});

describe("polls", () => {
  const poll = { question: "Pizza or pasta?", options: ["Pizza", "Pasta"], settings: {} };

  it("show the approver the question, every option and how voting works", () => {
    const description = describeAction({ type: "poll", chatId: "-100", poll }, { ...CONTEXT, kind: chatKind("send-poll") });
    expect(description.title).toBe("Send a poll to Family on Telegram");
    expect(description).toMatchObject({ autoApprovable: true, actionKind: { tag: "send-poll" }, implementsRevert: false });
    const shown = JSON.stringify(description);
    for (const part of ["Pizza or pasta?", "Pizza", "Pasta", "Anonymous: only the totals show", "One per person"]) {
      expect(shown).toContain(part);
    }
  });

  it("say when votes are public, several answers are allowed, and when it closes", () => {
    const shown = JSON.stringify(describeAction({
      type: "poll", chatId: "-100",
      poll: { ...poll, settings: { anonymous: false, multipleAnswers: true, openFor: 60, replyTo: "7" } },
    }, { ...CONTEXT, kind: undefined }));
    for (const part of ["Everyone in the chat can see who voted for what", "Several per person", "60 seconds", "In reply to"]) {
      expect(shown).toContain(part);
    }
  });

  it("mark a quiz's right answer and show its explanation", () => {
    const description = describeAction({
      type: "poll", chatId: "-100",
      poll: { question: "2 + 2?", options: ["3", "4"], settings: { correctOption: 1, explanation: "Count again." } },
    }, { ...CONTEXT, kind: undefined });
    expect(description.title).toBe("Send a quiz to Family on Telegram");
    expect(description.autoApprovable).toBe(false);
    const shown = JSON.stringify(description);
    expect(shown).toContain("4 (the right answer)");
    expect(shown).not.toContain("3 (the right answer)");
    expect(shown).toContain("Count again.");
  });

  it("read as a message with no votes while waiting to be sent", () => {
    expect(pendingMessage(4, { type: "poll", chatId: "5", poll: { ...poll, settings: { replyTo: "2" } }, submittedAt: 0 })).toEqual({
      id: "pending-4", chatId: "5", sentAt: "1970-01-01T00:00:00.000Z", fromBot: true, attachment: "poll",
      poll: {
        question: "Pizza or pasta?", options: [{ text: "Pizza", votes: 0 }, { text: "Pasta", votes: 0 }],
        totalVoters: 0, closed: false, anonymous: true, multipleAnswers: false,
      },
      replyTo: "2",
    });
  });

  it("show as closed once their closing is queued, and name the poll to the approver", () => {
    const kept = {
      id: "7", chatId: "5", sentAt: "2030-01-01T00:00:00.000Z", fromBot: true, attachment: "poll",
      poll: {
        question: "Pizza or pasta?", options: [{ text: "Pizza", votes: 2 }, { text: "Pasta", votes: 1 }],
        totalVoters: 3, closed: false, anonymous: true, multipleAnswers: false,
      },
    };
    const closing = { type: "closePoll" as const, chatId: "5", messageId: "7", submittedAt: 1 };
    expect(withPendingChanges([kept], [closing])[0].poll?.closed).toBe(true);
    expect(withPendingChanges([kept], [{ ...closing, chatId: "6" }])[0].poll?.closed).toBe(false);
    expect(pendingMessage(5, closing)).toBeUndefined();
    const description = describeAction(closing, { ...CONTEXT, kind: chatKind("send-poll"), target: kept });
    expect(description.title).toBe("Close a Telegram poll in Family");
    expect(JSON.stringify(description)).toContain("Pizza or pasta?");
    expect(JSON.stringify(description)).toContain("cannot be opened again");
  });
});

describe("locations and activity", () => {
  const AMSTERDAM = { latitude: 52.3676, longitude: 4.9041 };

  it("show the approver a bare location by its coordinates", () => {
    const description = describeAction(
      { type: "location", chatId: "-100", location: { ...AMSTERDAM, options: { replyTo: "7" } } },
      { ...CONTEXT, kind: chatKind("send-location") });
    expect(description.title).toBe("Send a location to Family on Telegram");
    expect(description).toMatchObject({ autoApprovable: true, actionKind: { tag: "send-location" } });
    expect(JSON.stringify(description)).toContain("52.3676, 4.9041");
    expect(JSON.stringify(description)).toContain("In reply to");
  });

  it("show a place by its name and address too", () => {
    const description = describeAction({
      type: "location", chatId: "-100",
      location: { ...AMSTERDAM, options: { name: "Bakery De Zon", address: "Dam 1, Amsterdam" } },
    }, { ...CONTEXT, kind: undefined });
    expect(description.title).toBe("Send a place to Family on Telegram");
    expect(description.autoApprovable).toBe(false);
    for (const part of ["Bakery De Zon", "Dam 1, Amsterdam", "52.3676, 4.9041"]) {
      expect(JSON.stringify(description)).toContain(part);
    }
  });

  it("read a location as a message while it waits, and activity as nothing", () => {
    expect(pendingMessage(3, {
      type: "location", chatId: "5", submittedAt: 0,
      location: { ...AMSTERDAM, options: { name: "Bakery De Zon", address: "Dam 1" } },
    })).toEqual({
      id: "pending-3", chatId: "5", sentAt: "1970-01-01T00:00:00.000Z", fromBot: true, attachment: "location",
      location: { ...AMSTERDAM, name: "Bakery De Zon", address: "Dam 1" },
    });
    expect(pendingMessage(4, { type: "activity", chatId: "5", activity: "typing", submittedAt: 0 })).toBeUndefined();
  });

  it("tell the approver that late activity is skipped", () => {
    const description = describeAction(
      { type: "activity", chatId: "-100", activity: "typing" }, { ...CONTEXT, kind: chatKind("show-activity") });
    expect(description.title).toBe("Show the bot busy in Family on Telegram");
    expect(description).toMatchObject({ autoApprovable: true, actionKind: { tag: "show-activity" } });
    expect(JSON.stringify(description)).toContain("it is skipped");
  });
});
