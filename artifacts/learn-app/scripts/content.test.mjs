import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import {
  validateCompare,
  validateNumberFill,
  validatePictureChoice,
  validateSort,
} from "../content/math/validate.ts";
import { books, getBook, getLesson, getUnit, unitLessonIds } from "../content/index.ts";

const units = books.flatMap((book) => book.units);
const lessons = units.flatMap((unit) => unit.lessons);
// A checked type with no lessons would pass its check without testing anything.
// Only types the catalog has no lessons of today may come back empty.
const notInCatalog = new Set(["arithmetic"]);
const byType = (type) => {
  const found = lessons.filter((lesson) => lesson.type === type);
  if (!notInCatalog.has(type)) assert.ok(found.length > 0, `no ${type} lessons in the catalog`);
  return found;
};

test("unit and lesson IDs are globally unique", () => {
  assert.equal(new Set(units.map((u) => u.id)).size, units.length);
  assert.equal(new Set(lessons.map((l) => l.id)).size, lessons.length);
});

test("every stored legacy lesson ID still exists", () => {
  for (let unit = 1; unit <= 8; unit++) {
    for (let n = 1; n <= 5; n++) assert.ok(getLesson(`u${unit}-${n}`), `u${unit}-${n}`);
  }
});

test("lesson numbers match their position in the unit", () => {
  for (const unit of units) {
    unit.lessons.forEach((lesson, i) => assert.equal(lesson.number, i + 1, lesson.id));
  }
});

test("books are the grade 1 to 6 books in order, with unique IDs", async () => {
  const { grades } = await import("../content/index.ts");
  assert.deepEqual(
    books.map((b) => b.id),
    grades.flatMap((g) => g.books.map((b) => b.id)),
  );
  assert.equal(new Set(books.map((b) => b.id)).size, books.length);
  assert.deepEqual(
    books.filter((b) => b.available).map((b) => b.id),
    ["arabic-1", "math-1"],
  );
});

test("every available book has lessons", () => {
  for (const book of books.filter((b) => b.available)) {
    assert.ok(
      book.units.some((u) => u.lessons.length > 0),
      book.id,
    );
  }
});

test("letter_pick answers point at the target letter", () => {
  for (const lesson of byType("letter_pick")) {
    for (const r of lesson.rounds) {
      assert.ok(r.correctIndex >= 0 && r.correctIndex < r.letters.length, lesson.id);
      assert.equal(r.letters[r.correctIndex], r.targetLetter, lesson.id);
    }
  }
});

test("word_read answers point at the word", () => {
  for (const lesson of byType("word_read")) {
    for (const r of lesson.rounds) {
      assert.ok(r.correctIndex >= 0 && r.correctIndex < r.choices.length, lesson.id);
      assert.equal(r.choices[r.correctIndex], r.word, lesson.id);
    }
  }
});

test("listen_pick answers are in range and are choices", () => {
  for (const lesson of byType("listen_pick")) {
    for (const q of lesson.questions) {
      assert.ok(q.correctIndex >= 0 && q.correctIndex < q.choices.length, lesson.id);
      const choice = q.choices[q.correctIndex];
      assert.equal(typeof choice.word, "string", lesson.id);
      assert.ok(choice.word.length > 0, lesson.id);
    }
  }
});

test("listen_pick answers match the spoken word", () => {
  // The bare letters of a word: no harakat, tatweel, punctuation or ال, one alif for every hamza form.
  const base = (s) =>
    s
      .replace(/[\u064B-\u0652\u0670ـ]/g, "")
      .replace(/[؟?،,.!:؛]/g, "")
      .replace(/[أإآٱ]/g, "ا")
      .split(/\s+/)
      .map((w) => w.replace(/^ال/, ""))
      .join(" ");
  // A first sound round shows syllables (no emoji). A syllable fits when the word starts with it
  // and does not cut a letter off its haraka; the answer is the longest fitting choice, so مَا
  // and not مَـ is the first sound of مَالَ, while دِ and not دِيـ is the first sound of دِيَارُ.
  const spoken = (s) => s.replace(/ـ/g, "");
  const fits = (word, syllable) =>
    word.startsWith(spoken(syllable)) &&
    !/^[\u064B-\u0652]/.test(word.slice(spoken(syllable).length));
  for (const lesson of byType("listen_pick")) {
    for (const q of lesson.questions) {
      const choice = q.choices[q.correctIndex];
      const longestFit = (c) =>
        fits(q.word, c.word) &&
        q.choices.every(
          (o) => o === c || !fits(q.word, o.word) || spoken(o.word).length < spoken(c.word).length,
        );
      const ok =
        choice.word === q.word ||
        (choice.emoji === "" ? longestFit(choice) : base(q.word).includes(base(choice.word)));
      assert.ok(ok, `${lesson.id}: ${choice.word} is not ${q.word}`);
    }
  }
});

test("trace lessons have non empty targets", () => {
  for (const lesson of byType("trace")) {
    assert.ok(lesson.targets.length > 0, lesson.id);
    for (const t of lesson.targets) assert.ok(t.guide && t.label && t.tts, lesson.id);
  }
});

test("build_word letters show the word joined, and tiles mark the letters that join on", () => {
  // The letter shows the syllables as one line of text without their tatweel, so together they
  // must be exactly the word, marks included.
  const noTatweel = (s) => s.replace(/ـ/g, "");
  // Letters that never join the letter after them; every other letter does.
  const NON_JOINING = new Set([..."اأإآٱدذرزوؤةء"]);
  const lastLetter = (s) => [...s.replace(/[ً-ْٰـ]/g, "")].at(-1);
  for (const lesson of byType("build_word")) {
    for (const r of lesson.rounds) {
      const sentence = r.word.includes(" ");
      assert.equal(r.syllables.map(noTatweel).join(sentence ? " " : ""), r.word, lesson.id);
      if (sentence) continue;
      // A tile is printed as in the book: مُـ joins on, رَا does not, the last one never does.
      r.syllables.forEach((s, i) => {
        const joins = i < r.syllables.length - 1 && !NON_JOINING.has(lastLetter(s));
        assert.equal(s.endsWith("ـ"), joins, `${lesson.id}: ${r.word} tile ${s}`);
      });
    }
  }
});

test("build_word syllables spell the word and every tile fits the train", () => {
  // Sentence trains load whole words, so the spaces between them do not count either.
  const letters = (s) => s.replace(/[ً-ْـ\s]/g, "");
  for (const lesson of byType("build_word")) {
    for (const r of lesson.rounds) {
      assert.ok(r.syllables.length >= 2 && r.syllables.length <= 4, `${lesson.id}: ${r.word}`);
      assert.ok(r.syllables.length + r.extras.length <= 6, `${lesson.id}: ${r.word}`);
      assert.equal(letters(r.syllables.join("")), letters(r.word), `${lesson.id}: ${r.word}`);
      for (const extra of r.extras)
        assert.ok(!r.syllables.includes(extra), `${lesson.id}: decoy ${extra} is in ${r.word}`);
      // A decoy must not sound like a syllable the child has to load (قُـ and قُ sound the same).
      const spoken = (s) => s.replace(/ـ/g, "");
      const open = r.syllables.filter((_, i) => !r.given?.includes(i));
      for (const extra of r.extras)
        assert.ok(
          !open.some((s) => spoken(s) === spoken(extra)),
          `${lesson.id}: decoy ${extra} sounds like a syllable of ${r.word}`,
        );
      if (r.given) {
        assert.ok(open.length > 0, `${lesson.id}: ${r.word} has nothing to load`);
        for (const i of r.given)
          assert.ok(i >= 0 && i < r.syllables.length, `${lesson.id}: ${r.word} given ${i}`);
      }
    }
  }
});

test("sentence copying writes exactly the words of its sentence", () => {
  for (const lesson of byType("trace").filter((l) => l.sentence)) {
    assert.deepEqual(
      lesson.targets.map((t) => t.label),
      lesson.sentence.split(" "),
      lesson.id,
    );
  }
});

test("counting answers are among the options", () => {
  for (const lesson of byType("counting")) {
    for (const r of lesson.rounds) assert.ok(r.options.includes(r.count), lesson.id);
  }
});

test("picture_choice rounds are valid", () => {
  for (const lesson of byType("picture_choice"))
    lesson.rounds.forEach((round, i) =>
      assert.deepEqual(validatePictureChoice(round), [], `${lesson.id} round ${i + 1}`),
    );
});

// Ordered rows (ordinal numbers) repeat one picture on purpose: the answer is its place.
// The model is not always the answer: "an object with the same shape as this solid" shows a different picture.
test("picture_choice answers are unique among their choices", () => {
  const key = (pics) => JSON.stringify(pics);
  for (const lesson of byType("picture_choice"))
    lesson.rounds.forEach((round, i) => {
      const answer = key(round.choices[round.correctIndex]);
      if (!round.ordered)
        assert.equal(
          round.choices.filter((c) => key(c) === answer).length,
          1,
          `${lesson.id} round ${i + 1}`,
        );
    });
});

test("compare rounds are valid", () => {
  for (const lesson of byType("compare"))
    lesson.rounds.forEach((round, i) =>
      assert.deepEqual(validateCompare(round), [], `${lesson.id} round ${i + 1}`),
    );
});

test("number_fill rounds are valid", () => {
  for (const lesson of byType("number_fill"))
    lesson.rounds.forEach((round, i) =>
      assert.deepEqual(validateNumberFill(round), [], `${lesson.id} round ${i + 1}`),
    );
});

test("sort lessons are valid", () => {
  for (const lesson of byType("sort")) assert.deepEqual(validateSort(lesson), [], lesson.id);
});

test("arithmetic results are non negative and among the options", () => {
  for (const lesson of byType("arithmetic")) {
    for (const r of lesson.rounds) {
      const result = r.op === "+" ? r.a + r.b : r.a - r.b;
      assert.ok(result >= 0, lesson.id);
      assert.ok(r.options.includes(result), lesson.id);
    }
  }
});

test("lookups resolve books, units, lessons and next lessons", () => {
  assert.equal(getBook("arabic-1")?.subject, "arabic");
  assert.equal(getBook("missing"), null);
  assert.equal(getUnit("a2")?.number, 2);
  assert.equal(getUnit("missing"), null);
  const found = getLesson("u2-1");
  assert.equal(found.book.id, "arabic-1");
  assert.equal(found.unit.id, "a2");
  assert.equal(found.next?.id, "u2-2");
  const last = getUnit("a1").lessons.at(-1);
  assert.equal(getLesson(last.id).next, null);
  assert.equal(getLesson("missing"), null);
  assert.deepEqual(unitLessonIds(getUnit("a1")), ["u1-1", "u1-2", "u1-3", "u1-4", "u1-5"]);
});

test("quiz options are unique within each round", () => {
  const unique = (values, id) =>
    assert.equal(new Set(values).size, values.length, `${id}: ${values.join(", ")}`);
  for (const lesson of byType("counting"))
    for (const r of lesson.rounds) unique(r.options, lesson.id);
  for (const lesson of byType("arithmetic"))
    for (const r of lesson.rounds) unique(r.options, lesson.id);
  for (const lesson of byType("letter_pick"))
    for (const r of lesson.rounds) unique(r.letters, lesson.id);
  for (const lesson of byType("word_read"))
    for (const r of lesson.rounds) unique(r.choices, lesson.id);
  for (const lesson of byType("listen_pick")) {
    for (const q of lesson.questions)
      unique(
        q.choices.map((c) => c.word),
        lesson.id,
      );
  }
});

test("every unit file is imported by the catalog", () => {
  const catalog = fs.readFileSync(new URL("../content/catalog.ts", import.meta.url), "utf8");
  for (const dir of ["arabic", "math", "science"]) {
    const files = fs
      .readdirSync(new URL(`../content/${dir}/`, import.meta.url))
      .filter((f) => /^(unit|bookUnit)\d+\.ts$/.test(f));
    assert.ok(files.length > 0, dir);
    for (const f of files)
      assert.ok(catalog.includes(`from "./${dir}/${f}"`), `${dir}/${f} is not in catalog.ts`);
  }
});

test("math lessons rebuilt from the book use math-u ids", () => {
  for (const lesson of lessons.filter((l) => l.id.startsWith("math-")))
    assert.match(lesson.id, /^math-u\d+-\d+$/, lesson.id);
});
