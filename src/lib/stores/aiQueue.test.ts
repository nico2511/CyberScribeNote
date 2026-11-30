import { beforeEach, describe, expect, it } from "vitest";
import {
  aiQueue,
  beginAiRequest,
  clearSuggestionsForNote,
  dismissAllSuggestionsForNote,
  dismissCompanionIssue,
  dismissSuggestion,
  pushCompanionIssue,
  suggestionsForActiveNote,
  editorHighlightFromSuggestions,
  endAiRequest,
  isAiQuiet,
  pushSuggestion,
  resetAiQueue,
  silenceAiHelpers,
  stillCurrentAiRequest,
} from "./aiQueue.svelte";
import { noteSession } from "./noteSession.svelte";

describe("aiQueue", () => {
  beforeEach(() => {
    resetAiQueue();
    noteSession.selectedPath = "a.md";
    noteSession.aiEpoch = 1;
  });

  it("pushSuggestion assigns id and note path", () => {
    pushSuggestion({
      action: "correct",
      label: "Correction",
      scope: "note",
      proposedText: "fixed",
      originalText: "fix",
      source: "manual",
    });
    expect(aiQueue.aiSuggestions.length).toBe(1);
    expect(aiQueue.aiSuggestions[0].notePath).toBe("a.md");
    expect(aiQueue.aiSuggestions[0].id).toBeTruthy();
  });

  it("dismissSuggestion removes by id", () => {
    pushSuggestion({
      action: "correct",
      label: "x",
      scope: "note",
      proposedText: "a",
      originalText: "b",
      source: "manual",
      id: "test-id",
    });
    dismissSuggestion("test-id");
    expect(aiQueue.aiSuggestions).toHaveLength(0);
  });

  it("stillCurrentAiRequest tracks epoch and path", () => {
    expect(stillCurrentAiRequest(1, "a.md")).toBe(true);
    noteSession.aiEpoch = 2;
    expect(stillCurrentAiRequest(1, "a.md")).toBe(false);
  });

  it("silenceAiHelpers blocks proactive window", () => {
    silenceAiHelpers(5000);
    expect(isAiQuiet()).toBe(true);
  });

  it("editorHighlightFromSuggestions returns latest selection", () => {
    pushSuggestion({
      action: "correct",
      label: "x",
      scope: "sel",
      proposedText: "a",
      originalText: "b",
      source: "manual",
      selection: { start: 2, end: 5, text: "foo" },
    });
    expect(editorHighlightFromSuggestions()).toEqual({ start: 2, end: 5 });
  });

  it("beginAiRequest and endAiRequest track loading depth", () => {
    expect(aiQueue.aiLoading).toBe(false);
    beginAiRequest({ requestId: "req-a" });
    expect(aiQueue.aiLoading).toBe(true);
    expect(aiQueue.activeRequestId).toBe("req-a");
    beginAiRequest();
    expect(aiQueue.aiLoading).toBe(true);
    endAiRequest();
    expect(aiQueue.aiLoading).toBe(true);
    endAiRequest("req-a");
    expect(aiQueue.aiLoading).toBe(false);
    expect(aiQueue.activeRequestId).toBeNull();
  });

  it("suggestionsForActiveNote filters display without erasing other notes", () => {
    pushSuggestion({
      action: "correct",
      label: "sur a",
      scope: "note",
      proposedText: "a",
      originalText: "b",
      source: "manual",
      notePath: "a.md",
    });
    pushSuggestion({
      action: "correct",
      label: "sur b",
      scope: "note",
      proposedText: "c",
      originalText: "d",
      source: "manual",
      notePath: "b.md",
    });
    expect(aiQueue.aiSuggestions).toHaveLength(2);
    noteSession.selectedPath = "a.md";
    expect(suggestionsForActiveNote("a.md")).toHaveLength(1);
    expect(suggestionsForActiveNote("a.md")[0].label).toBe("sur a");
    noteSession.selectedPath = "b.md";
    expect(suggestionsForActiveNote("b.md")).toHaveLength(1);
    expect(suggestionsForActiveNote("b.md")[0].label).toBe("sur b");
    noteSession.selectedPath = "a.md";
    expect(suggestionsForActiveNote("a.md")).toHaveLength(1);
  });

  it("dismissAllSuggestionsForNote keeps suggestions for other notes", () => {
    pushSuggestion({
      action: "correct",
      label: "x",
      scope: "note",
      proposedText: "a",
      originalText: "b",
      source: "manual",
      notePath: "a.md",
    });
    pushSuggestion({
      action: "correct",
      label: "y",
      scope: "note",
      proposedText: "c",
      originalText: "d",
      source: "manual",
      notePath: "b.md",
    });
    dismissAllSuggestionsForNote("a.md");
    expect(aiQueue.aiSuggestions).toHaveLength(1);
    expect(aiQueue.aiSuggestions[0].notePath).toBe("b.md");
  });

  it("pushCompanionIssue and dismissCompanionIssue", () => {
    pushCompanionIssue({
      message: "Erreur test",
      retry: { kind: "skill", skillId: "clarify" },
    });
    expect(aiQueue.companionIssues).toHaveLength(1);
    const id = aiQueue.companionIssues[0].id;
    dismissCompanionIssue(id);
    expect(aiQueue.companionIssues).toHaveLength(0);
  });

  it("clearSuggestionsForNote filters by path", () => {
    pushSuggestion({
      action: "correct",
      label: "x",
      scope: "note",
      proposedText: "a",
      originalText: "b",
      source: "manual",
      notePath: "a.md",
    });
    pushSuggestion({
      action: "correct",
      label: "y",
      scope: "note",
      proposedText: "c",
      originalText: "d",
      source: "manual",
      notePath: "b.md",
    });
    clearSuggestionsForNote("a.md");
    expect(aiQueue.aiSuggestions).toHaveLength(1);
    expect(aiQueue.aiSuggestions[0].notePath).toBe("b.md");
  });
});