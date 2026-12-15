/*
 * Game logic.
 *
 * Flow: initMap (Google calls it) -> startQuiz -> askCurrentQuestion
 *       -> handleMapDoubleClick once per question -> finishQuiz
 *
 * Extra features:
 *   - Timer that stops on the last answer
 *   - Best score saved in the browser (most correct, then fastest time)
 *   - Map animation: the answer rectangle pulses green or red
 *   - Question card shakes when the answer is wrong
 *   - Progress dots show which questions were right or wrong
 *   - Questions come in a random order, and the game can be restarted
 */
"use strict";

const QUESTION_COUNT = QUIZ_LOCATIONS.length;
const BEST_RUN_STORAGE_KEY = "matadorMapQuiz.bestRun";

const TIMER_REFRESH_MS = 250;
const NEXT_QUESTION_DELAY_MS = 1100;
const PULSE_DURATION_MS = 1200;
const PULSE_COUNT = 3;
const RESTING_FILL_OPACITY = 0.4;
const PULSE_EXTRA_OPACITY = 0.35;
const MAP_EDGE_PADDING_PX = 24;
const DEBUG_OUTLINE_COLOR = "#38bdf8";

// Spoken by screen readers, since the dots otherwise show their state only by color.
const DOT_STATE_LABELS = {
  "is-current": "current question",
  "is-correct": "correct",
  "is-wrong": "wrong",
};

const ANSWER_STYLES = {
  correct: { color: "#22c55e", feedback: "Correct! Nice work.", dotClass: "is-correct" },
  wrong: { color: "#ef4444", feedback: "Not quite. The right spot is shown in red.", dotClass: "is-wrong" },
};

// Assignment rule: no panning and no zooming of any kind.
const LOCKED_MAP_OPTIONS = {
  mapTypeId: "satellite",       // aerial photo, like the reference design; use "roadmap" for a street map
  tilt: 0,                      // keep the photo straight down instead of the 45° view
  disableDefaultUI: true,       // removes zoom buttons, Street View and map-type controls
  gestureHandling: "none",      // blocks dragging, scroll-wheel zoom and pinch zoom
  keyboardShortcuts: false,     // blocks arrow-key panning and +/- zoom
  disableDoubleClickZoom: true, // a double-click is an answer here, not a zoom
  clickableIcons: false,
};

const game = {
  map: null,
  questions: [],
  questionIndex: 0,
  correctCount: 0,
  answerShapes: [],
  startedAt: 0,
  stoppedAt: 0,
  timerId: null,
  nextQuestionTimeoutId: null,
  isWaitingForAnswer: false,
};

/* ---------- Setup ---------- */

// Google Maps calls this when its library has loaded (callback=initMap in index.html).
function initMap() {
  game.map = new google.maps.Map(document.getElementById("map"), {
    ...CAMPUS_MAP_VIEW,
    ...LOCKED_MAP_OPTIONS,
  });
  fitMapToQuizArea();
  game.map.addListener("dblclick", handleMapDoubleClick);
  $(window).on("resize", fitMapToQuizArea);

  renderProgressDots();
  renderBestRun(loadBestRun());
  showCard({
    title: "Ready to play?",
    hint: "Find 5 spots on campus. Double-click where you think each one is.",
  });
  $("#start-button, #restart-button").on("click", startQuiz);
  $("#start-button").prop("disabled", false);

  if (isDebugMode()) enableDebugMode();
}
window.initMap = initMap;

// Google calls this if the API key is missing, wrong or restricted.
window.gm_authFailure = function showKeyProblem() {
  showCard({ eyebrow: "Map error", title: "API key problem", hint: "Check the key in index.html and its restrictions." });
};

/* ---------- Game flow ---------- */

function startQuiz() {
  resetBoard();
  game.questions = shuffle(QUIZ_LOCATIONS);
  game.startedAt = performance.now();
  game.timerId = setInterval(renderTimer, TIMER_REFRESH_MS);
  $("#start-button").attr("hidden", true);
  $("#restart-button").removeAttr("hidden");
  askCurrentQuestion();
}

function resetBoard() {
  clearInterval(game.timerId);
  clearTimeout(game.nextQuestionTimeoutId);
  game.answerShapes.forEach((shape) => shape.setMap(null));
  game.answerShapes = [];
  game.questionIndex = 0;
  game.correctCount = 0;
  game.stoppedAt = 0;
  renderProgressDots();
  renderScore();
}

function askCurrentQuestion() {
  showCard({
    eyebrow: `Question ${game.questionIndex + 1} of ${QUESTION_COUNT}`,
    title: `Find ${currentLocation().name}`,
    hint: "Double-click on the correct location on the map.",
  });
  setDotClass(game.questionIndex, "is-current");
  game.isWaitingForAnswer = true;
}

function handleMapDoubleClick(event) {
  if (!game.isWaitingForAnswer) return;
  game.isWaitingForAnswer = false;

  const location = currentLocation();
  const isCorrect = isInsideBounds(event.latLng, location.bounds);
  if (isCorrect) game.correctCount += 1;
  if (isLastQuestion()) stopTimer();

  showAnswer(location, isCorrect);
  game.nextQuestionTimeoutId = setTimeout(goToNextQuestion, NEXT_QUESTION_DELAY_MS);
}

function goToNextQuestion() {
  game.questionIndex += 1;
  if (game.questionIndex >= QUESTION_COUNT) {
    finishQuiz();
    return;
  }
  askCurrentQuestion();
}

function finishQuiz() {
  const run = { correct: game.correctCount, elapsedMs: elapsedMs() };
  const previousBest = loadBestRun();
  const isNewBest = isBetterRun(run, previousBest);
  if (isNewBest) saveBestRun(run);

  renderResults(run, isNewBest);
  renderBestRun(isNewBest ? run : previousBest);
  $("#restart-button").attr("hidden", true);
  $("#start-button").text("Play again").removeAttr("hidden");
}

/* ---------- Answer checking ---------- */

function currentLocation() {
  return game.questions[game.questionIndex];
}

function isLastQuestion() {
  return game.questionIndex === QUESTION_COUNT - 1;
}

function isInsideBounds(latLng, bounds) {
  const lat = latLng.lat();
  const lng = latLng.lng();
  const isInsideLatitude = lat >= bounds.south && lat <= bounds.north;
  const isInsideLongitude = lng >= bounds.west && lng <= bounds.east;
  return isInsideLatitude && isInsideLongitude;
}

/* ---------- Showing results ---------- */

function showAnswer(location, isCorrect) {
  const style = isCorrect ? ANSWER_STYLES.correct : ANSWER_STYLES.wrong;
  drawAnswerArea(location.bounds, style.color);
  setDotClass(game.questionIndex, style.dotClass);
  showFeedback(style.feedback, style.dotClass);
  renderScore();
  if (!isCorrect) shakeQuestionCard();
}

function drawAnswerArea(bounds, color) {
  const rectangle = new google.maps.Rectangle({
    map: game.map,
    bounds,
    strokeColor: color,
    strokeWeight: 3,
    fillColor: color,
    fillOpacity: RESTING_FILL_OPACITY,
    clickable: false, // lets a double-click on an old rectangle still reach the map
  });
  game.answerShapes.push(rectangle);
  pulseShape(rectangle);
}

// Fades the fill up and down a few times, settling back to the resting opacity.
function pulseShape(shape) {
  const pulseStart = performance.now();

  function drawFrame(now) {
    const progress = Math.min((now - pulseStart) / PULSE_DURATION_MS, 1);
    const wave = Math.abs(Math.sin(progress * Math.PI * PULSE_COUNT));
    shape.setOptions({ fillOpacity: RESTING_FILL_OPACITY + PULSE_EXTRA_OPACITY * wave * (1 - progress) });
    if (progress < 1) requestAnimationFrame(drawFrame);
  }
  requestAnimationFrame(drawFrame);
}

function shakeQuestionCard() {
  const $card = $("#question-card");
  $card.addClass("is-shaking").one("animationend", () => $card.removeClass("is-shaking"));
}

/* ---------- Question card ---------- */

// An empty eyebrow is hidden because its CSS would still draw the thin red lines.
function showCard({ eyebrow = "", title, hint }) {
  $("#question-eyebrow").text(eyebrow).prop("hidden", !eyebrow);
  $("#question-title").text(title);
  $("#question-hint").text(hint).removeClass("is-correct is-wrong");
}

function showFeedback(message, resultClass) {
  $("#question-hint").text(message).addClass(resultClass);
}

function renderResults(run, isNewBest) {
  const incorrect = QUESTION_COUNT - run.correct;
  const bestNote = isNewBest ? " · New best!" : "";
  showCard({
    eyebrow: "Results",
    title: `${run.correct} Correct, ${incorrect} Incorrect`,
    hint: `Finished in ${formatTime(run.elapsedMs)}${bestNote}`,
  });
}

/* ---------- Score and progress dots ---------- */

function renderScore() {
  $("#score").text(`${game.correctCount} / ${QUESTION_COUNT}`);
}

function renderProgressDots() {
  const dots = QUIZ_LOCATIONS.map((_, index) =>
    $("<li>", {
      class: "progress__dot",
      text: index + 1,
      "aria-label": `Question ${index + 1}: not answered yet`,
    }),
  );
  $("#progress").empty().append(dots);
}

function setDotClass(index, className) {
  $("#progress .progress__dot")
    .eq(index)
    .removeClass("is-current is-correct is-wrong")
    .addClass(className)
    .attr("aria-label", `Question ${index + 1}: ${DOT_STATE_LABELS[className]}`);
}

/* ---------- Timer ---------- */

// Counts up during the game; after the last answer it stays at the final time.
function elapsedMs() {
  const endTime = game.stoppedAt || performance.now();
  return endTime - game.startedAt;
}

function stopTimer() {
  game.stoppedAt = performance.now();
  clearInterval(game.timerId);
  renderTimer();
}

function renderTimer() {
  $("#timer").text(formatTime(elapsedMs()));
}

// 83456 ms -> "01:23"
function formatTime(milliseconds) {
  const totalSeconds = Math.floor(milliseconds / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

/* ---------- Best score ---------- */

// More correct answers wins; on a tie, the faster time wins.
function isBetterRun(run, bestRun) {
  if (!bestRun) return true;
  if (run.correct !== bestRun.correct) return run.correct > bestRun.correct;
  return run.elapsedMs < bestRun.elapsedMs;
}

function loadBestRun() {
  try {
    return JSON.parse(localStorage.getItem(BEST_RUN_STORAGE_KEY));
  } catch {
    return null;
  }
}

function saveBestRun(run) {
  try {
    localStorage.setItem(BEST_RUN_STORAGE_KEY, JSON.stringify(run));
  } catch {
    // Some browsers block storage (private windows); the game still works without it.
  }
}

function renderBestRun(bestRun) {
  const text = bestRun ? `${bestRun.correct}/${QUESTION_COUNT} in ${formatTime(bestRun.elapsedMs)}` : "—";
  $("#best-score").text(`Best: ${text}`);
}

/* ---------- Map framing ---------- */

// Zooms the map so every quiz location fits inside the map panel.
function fitMapToQuizArea() {
  game.map.fitBounds(quizAreaBounds(), MAP_EDGE_PADDING_PX);
}

// The smallest box that holds every quiz location.
function quizAreaBounds() {
  const areaBounds = new google.maps.LatLngBounds();
  QUIZ_LOCATIONS.forEach((location) => {
    areaBounds.extend({ lat: location.bounds.north, lng: location.bounds.east });
    areaBounds.extend({ lat: location.bounds.south, lng: location.bounds.west });
  });
  return areaBounds;
}

/* ---------- Helpers ---------- */

// Fisher–Yates shuffle on a copy, so QUIZ_LOCATIONS keeps its original order.
function shuffle(items) {
  const shuffled = [...items];
  for (let i = shuffled.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled;
}

/* ---------- Debug mode: open index.html?debug ---------- */

function isDebugMode() {
  return new URLSearchParams(window.location.search).has("debug");
}

// Outlines every answer area, lets you zoom and drag, and prints the coordinates
// of each double-click to the console so you can adjust js/index.js.
function enableDebugMode() {
  game.map.setOptions({ gestureHandling: "greedy" });
  QUIZ_LOCATIONS.forEach((location) => {
    new google.maps.Rectangle({
      map: game.map,
      bounds: location.bounds,
      strokeColor: DEBUG_OUTLINE_COLOR,
      strokeWeight: 2,
      fillOpacity: 0,
      clickable: false,
    });
  });
  game.map.addListener("dblclick", (event) => {
    console.log(`lat: ${event.latLng.lat().toFixed(5)}, lng: ${event.latLng.lng().toFixed(5)}`);
  });
}