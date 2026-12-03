import { act, fireEvent, screen } from "@testing-library/react-native";
import React from "react";
import {
  BuildWordActivity,
  DEPART_MS,
  GAP,
  letterParts,
  letterText,
  spokenSyllable,
} from "@/components/activities/BuildWordActivity";
import { lessonOf, renderActivity } from "@/test-utils/activities";

const speech = jest.requireMock("expo-speech") as { speak: jest.Mock };
// Round 1: بَيَانُ = بَـ / يَا / نُ, decoy يُو. Round 2: يَدُ = يَـ / دُ, decoys يُـ and دَا.
const lesson = lessonOf("u3-3", "build_word");

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
});
afterEach(() => jest.useRealTimers());

const tap = (syllable: string) => fireEvent.press(screen.getByRole("button", { name: syllable }));
const depart = () => act(() => jest.advanceTimersByTime(DEPART_MS));
const spoken = () => speech.speak.mock.calls.map(([text]) => text);

function render(onRoundResult = jest.fn(), onComplete = jest.fn()) {
  renderActivity(
    <BuildWordActivity
      lesson={lesson}
      color="#EA580C"
      attemptKey="a:1"
      onComplete={onComplete}
      onRoundResult={onRoundResult}
    />,
  );
  return { onRoundResult, onComplete };
}

test("loads the syllables in reading order and says the word", () => {
  const { onRoundResult } = render();
  // Hudhud's letter is not a review item: rounds count for the score only.
  act(() => jest.advanceTimersByTime(400));
  expect(spoken()).toContain("بَيَانُ");

  tap("بَـ");
  tap("يَا");
  // One line of text, so the letters join: بَيَا and the gap line for نُ.
  expect(screen.getByTestId("letter-word")).toHaveTextContent(`بَيَا${GAP}`);
  expect(screen.getByTestId("letter-word")).toHaveProp("accessibilityLabel", "بَيَا؟");
  tap("نُ");

  expect(screen.getByTestId("letter-word")).toHaveTextContent("بَيَانُ");
  expect(screen.getAllByText("بَيَانُ")).toHaveLength(2); // the letter and the result below
  expect(spoken().at(-1)).toContain("بَيَانُ");
  expect(screen.queryByRole("button", { name: "يُو" })).toBeNull();
  expect(onRoundResult).not.toHaveBeenCalled();
});

test("a wrong tile shakes, says the needed syllable and costs the round", () => {
  const { onComplete } = render();
  tap("يُو"); // decoy: بَـ was needed (spoken without its tatweel)
  expect(spoken().at(-1)).toBe("بَ");
  expect(screen.getByTestId("slot-0")).toHaveTextContent(GAP);
  tap("بَـ");
  tap("يَا");
  tap("نُ");
  depart();

  expect(screen.getByTestId("story-progress")).toHaveProp("aria-valuenow", 2);
  for (const s of ["يَـ", "دُ"]) tap(s);
  depart();
  for (const s of ["يُو", "لَـ", "دُ"]) tap(s);
  depart();
  for (const s of ["بَيْـ", "تُ"]) tap(s);
  depart();
  for (const s of ["يُـ", "دَا", "رُ"]) tap(s);
  depart();

  expect(onComplete).toHaveBeenCalledTimes(1);
  expect(onComplete).toHaveBeenCalledWith({ correct: 4, total: 5 });
});

test("tatweel is dropped from spoken syllables", () => {
  expect(spokenSyllable("يُـ")).toBe("يُ");
  expect(spokenSyllable("بَيْـ")).toBe("بَيْ");
});

test("complete the word: given syllables are already written, only the gap is loaded", () => {
  // u6-5 round 1: قِدْرُ = قِدْ / رُ with رُ given; decoys قَا and قُو.
  const gapLesson = lessonOf("u6-5", "build_word");
  const onComplete = jest.fn();
  renderActivity(
    <BuildWordActivity
      lesson={gapLesson}
      color="#EA580C"
      attemptKey="a:1"
      onComplete={onComplete}
    />,
  );
  // قِدْ does not join on, so its gap stands apart from رُ, as د does in the word.
  expect(screen.getByTestId("letter-word")).toHaveTextContent(`${GAP}\u2009رُ`);
  expect(screen.queryByRole("button", { name: "رُ" })).toBeNull();
  tap("قِدْ");
  expect(screen.getByTestId("letter-word")).toHaveTextContent("قِدْرُ");
});

test("sentence letter: the words are placed in reading order", () => {
  // u7-29: ذَهَبَ جُبْرَانُ إِلَى الْمَسْجِدِ, decoy جَارُ.
  const sentenceLesson = lessonOf("u7-29", "build_word");
  const onComplete = jest.fn();
  renderActivity(
    <BuildWordActivity
      lesson={sentenceLesson}
      color="#EA580C"
      attemptKey="a:1"
      onComplete={onComplete}
    />,
  );
  tap("جُبْرَانُ"); // ذَهَبَ comes first
  expect(spoken().at(-1)).toBe("ذَهَبَ");
  for (const word of ["ذَهَبَ", "جُبْرَانُ", "إِلَى", "الْمَسْجِدِ"]) tap(word);
  expect(screen.getByTestId("letter-word")).toHaveTextContent("ذَهَبَ جُبْرَانُ إِلَى الْمَسْجِدِ");
  expect(screen.getAllByText("ذَهَبَ جُبْرَانُ إِلَى الْمَسْجِدِ")).toHaveLength(2);
  depart();
  expect(onComplete).toHaveBeenCalledWith({ correct: 0, total: 1 });
});

test("the letter joins its syllables into the word, with a gap line for each open one", () => {
  const syllables = ["يُـ", "دَا", "رُ"];
  expect(letterText(letterParts(syllables, () => true))).toBe("يُدَارُ");
  // دَا does not join on: its gap is kept apart from رُ.
  expect(letterText(letterParts(syllables, (i) => i !== 1))).toBe(`يُ${GAP}\u2009رُ`);
  // يُـ joins on: its gap runs into دَا.
  expect(letterText(letterParts(syllables, (i) => i !== 0))).toBe(`${GAP}دَارُ`);
  // Open gaps side by side stand apart, so the child sees how many are missing.
  expect(letterText(letterParts(syllables, () => false))).toBe(`${GAP} ${GAP} ${GAP}`);
  // Sentences keep the spaces between their words.
  expect(letterText(letterParts(["ذَهَبَ", "جُبْرَانُ"], () => true, true))).toBe(
    "ذَهَبَ جُبْرَانُ",
  );
});
