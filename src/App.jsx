import { useState, useEffect, useReducer, useCallback, useMemo, useRef } from "react"
import { PieChart, Pie, Cell, ResponsiveContainer } from "recharts"
import { Search, ExternalLink, Plus, Check, X, Clock, Target, Zap, BookOpen, Shuffle, Settings, Play, RotateCcw, Copy, ChevronDown, ChevronUp, Filter, ArrowUpDown, AlertTriangle, Calendar, Trophy, Eye, EyeOff } from "lucide-react"
import _ from "lodash"

// === FOUNDATION (Theme, Enums, SREngine, Reducer, Storage) ===
// =============================================================================
// 03_foundation.js — Theme, Enums, SREngine, Reducer, Storage
// NO imports, NO exports — globals referenced by all other fragments
// =============================================================================

// =============================================================================
// Section 1: Theme
// =============================================================================
const THEMES = {
  dark: {
    bg:       '#272822',
    surface:  '#2E2E28',
    elevated: '#3E3D32',
    border:   '#3E3D32',
    text:     '#F8F8F2',
    muted:    '#75715E',
    green:    '#A6E22E',
    yellow:   '#E6DB74',
    pink:     '#F92672',
    blue:     '#66D9EF',
    purple:   '#AE81FF',
    orange:   '#FD971F',
  },
  light: {
    bg:       '#FAFAF9',
    surface:  '#FFFFFF',
    elevated: '#F0F0EC',
    border:   '#E0DFD8',
    text:     '#1E1E1E',
    muted:    '#8C8980',
    green:    '#4CAF50',
    yellow:   '#F9A825',
    pink:     '#E91E63',
    blue:     '#1E88E5',
    purple:   '#7C4DFF',
    orange:   '#FB8C00',
  },
};

let T = { ...THEMES.dark };

function applyTheme(mode) {
  const chosen = THEMES[mode] || THEMES.dark;
  Object.assign(T, chosen);
}

const DIFF_COLOR = { get Easy() { return T.green; }, get Medium() { return T.yellow; }, get Hard() { return T.pink; } };

const FONT = "'JetBrains Mono', 'Fira Code', 'Source Code Pro', 'Cascadia Code', 'Consolas', monospace";

// =============================================================================
// Section 2: Enums
// =============================================================================
const CATEGORIES = [
  "Array / String", "Two Pointers", "Sliding Window", "Matrix",
  "Hashmap", "Intervals", "Stack", "Linked List",
  "Binary Tree General", "Binary Tree BFS", "Binary Search Tree",
  "Graph General", "Graph BFS", "Trie", "Backtracking",
  "Divide & Conquer", "Kadane's Algorithm", "Binary Search",
  "Heap", "Bit Manipulation", "Math", "1D DP", "Multidimensional DP"
];

const DIFFICULTIES = ["Easy", "Medium", "Hard"];

const STATUSES = ["Not Started", "Attempted", "Solved", "Revisit"];

const STUMBLE_REASONS = [
  "Forgot Approach", "Wrong Complexity", "Missed Edge Case",
  "Couldn't Code", "TLE", "Couldn't Start"
];

// =============================================================================
// Section 3: SREngine — Spaced Repetition Engine
// =============================================================================

// Top-level helpers usable by other fragments
function daysBetween(a, b) {
  if (!a || !b) return 0;
  const msPerDay = 1000 * 60 * 60 * 24;
  return Math.round((new Date(b) - new Date(a)) / msPerDay);
}

function daysSince(date) {
  if (!date) return 0;
  const msPerDay = 1000 * 60 * 60 * 24;
  return Math.max(0, Math.round((Date.now() - new Date(date)) / msPerDay));
}

function addDays(date, n) {
  const d = new Date(date);
  d.setDate(d.getDate() + n);
  return d;
}

function calculateNextReview(confidence, previousInterval, overdueDays) {
  const BASE_INTERVALS = { 1: 1, 2: 3, 3: 7, 4: 14, 5: 30 };
  const safeConfidence = Math.max(1, Math.min(5, confidence || 1));
  const baseInterval = BASE_INTERVALS[safeConfidence] || 1;

  let newInterval;

  if (!previousInterval || previousInterval === 0) {
    // First solve: use base interval directly
    newInterval = baseInterval;
  } else if (confidence >= 3) {
    // Good recall — extend interval
    newInterval = Math.min(previousInterval * 1.5, 60);
  } else {
    // Poor recall — reset to base
    newInterval = baseInterval;
  }

  // Grace decay based on overdue days (skip if overdueDays is 0)
  if (overdueDays && overdueDays > 0) {
    if (overdueDays >= 14) {
      // Hard reset
      newInterval = 3;
    } else if (overdueDays >= 7) {
      newInterval = newInterval * 0.5;
    } else if (overdueDays >= 3) {
      newInterval = newInterval * 0.8;
    }
    // 0-2 days: no penalty
  }

  return {
    nextRevisionDate: addDays(new Date(), Math.round(newInterval)).toISOString()
  };
}

function calculatePriority(problem, patternSuccessRates) {
  const overdueDays = Math.max(0, daysSince(problem.nextRevisionDate));
  const interval = daysBetween(problem.lastSolvedDate, problem.nextRevisionDate) || 1;
  const diffWeight = { Easy: 1, Medium: 2, Hard: 3 };
  const weight = diffWeight[problem.difficulty] || 1;

  const tags = problem.patternTags || [];
  const rates = tags.map(tag => {
    const key = Object.keys(patternSuccessRates || {}).find(k => k === tag);
    return key !== undefined ? patternSuccessRates[key] : null;
  }).filter(r => r !== null);

  const avgRate = rates.length > 0 ? rates.reduce((a, b) => a + b, 0) / rates.length : 0;
  const patternWeakness = Math.max(1 - avgRate, 0.1);

  return (overdueDays / interval) * weight * patternWeakness;
}

function getTodayQueue(problems, patternSuccessRates, dailyBudget) {
  const today = new Date();
  today.setHours(23, 59, 59, 999);

  const eligible = (problems || []).filter(p => {
    if (p.status !== "Solved" && p.status !== "Revisit") return false;
    if (!p.nextRevisionDate) return false;
    return new Date(p.nextRevisionDate) <= today;
  });

  const withPriority = eligible.map(p => ({
    ...p,
    _priority: calculatePriority(p, patternSuccessRates || {})
  }));

  withPriority.sort((a, b) => b._priority - a._priority);

  return withPriority.slice(0, dailyBudget || 5).map(({ _priority, ...p }) => p);
}

function getPatternSuccessRates(problems) {
  const tagMap = {};

  (problems || []).forEach(p => {
    (p.patternTags || []).forEach(tag => {
      if (!tagMap[tag]) tagMap[tag] = { success: 0, total: 0 };
      tagMap[tag].total += 1;
      if ((p.confidence || 0) >= 4) tagMap[tag].success += 1;
    });
  });

  const rates = {};
  Object.entries(tagMap).forEach(([tag, { success, total }]) => {
    rates[tag] = total > 0 ? success / total : 0;
  });
  return rates;
}

function getCatchUpInfo(problems, dailyBudget) {
  const today = new Date();
  today.setHours(23, 59, 59, 999);

  const budget = dailyBudget || 5;

  const overdueCount = (problems || []).filter(p => {
    if (p.status !== "Solved" && p.status !== "Revisit") return false;
    if (!p.nextRevisionDate) return false;
    return new Date(p.nextRevisionDate) <= today;
  }).length;

  return {
    overdueCount,
    daysToRecover: Math.ceil(overdueCount / budget),
    showBanner: overdueCount > budget * 2
  };
}

const SREngine = {
  calculateNextReview,
  calculatePriority,
  getTodayQueue,
  getPatternSuccessRates,
  getCatchUpInfo,
};

// =============================================================================
// Section 4: State & Reducer
// =============================================================================
const initialState = {
  problems: [],
  patterns: [],
  settings: { dailyBudget: 5, interviewDate: null, theme: 'dark' },
  activeTab: 'dashboard',
  selectedProblemId: null,
  showQuickLog: false,
  showAddProblem: false,
  loading: true,
  storageWarning: false,
};

const ACTIONS = {
  INIT_DATA:           'INIT_DATA',
  SET_TAB:             'SET_TAB',
  SELECT_PROBLEM:      'SELECT_PROBLEM',
  TOGGLE_QUICKLOG:     'TOGGLE_QUICKLOG',
  TOGGLE_ADD_PROBLEM:  'TOGGLE_ADD_PROBLEM',
  UPDATE_PROBLEM:      'UPDATE_PROBLEM',
  ADD_PROBLEM:         'ADD_PROBLEM',
  DELETE_PROBLEM:      'DELETE_PROBLEM',
  UPDATE_PATTERN:      'UPDATE_PATTERN',
  ADD_PATTERN:         'ADD_PATTERN',
  DELETE_PATTERN:      'DELETE_PATTERN',
  UPDATE_SETTINGS:     'UPDATE_SETTINGS',
  SEED_ALL:            'SEED_ALL',
  RESET_ALL:           'RESET_ALL',
  FORGIVE_EASY:        'FORGIVE_EASY',
  SET_STORAGE_WARNING: 'SET_STORAGE_WARNING',
  TOGGLE_THEME:        'TOGGLE_THEME',
};

function reducer(state, action) {
  switch (action.type) {

    case ACTIONS.INIT_DATA: {
      const mergedSettings = { ...state.settings, ...(action.payload.settings || {}) };
      applyTheme(mergedSettings.theme || 'dark');
      return {
        ...state,
        problems: action.payload.problems || [],
        patterns: action.payload.patterns || [],
        settings: mergedSettings,
        loading: false,
      };
    }

    case ACTIONS.SET_TAB: {
      return { ...state, activeTab: action.payload, selectedProblemId: null };
    }

    case ACTIONS.SELECT_PROBLEM: {
      return { ...state, selectedProblemId: action.payload };
    }

    case ACTIONS.TOGGLE_QUICKLOG: {
      return { ...state, showQuickLog: action.payload !== undefined ? action.payload : !state.showQuickLog };
    }

    case ACTIONS.TOGGLE_ADD_PROBLEM: {
      return { ...state, showAddProblem: action.payload !== undefined ? action.payload : !state.showAddProblem };
    }

    case ACTIONS.UPDATE_PROBLEM: {
      const updatedProblems = state.problems.map(p => {
        if (p.id !== action.payload.id) return p;

        const changes = action.payload.changes || action.payload;
        let updatedProblem = { ...p, ...changes };

        // Automatic scheduling: first time a problem is marked Solved with confidence
        if (
          updatedProblem.status === "Solved" &&
          updatedProblem.confidence > 0 &&
          (p.lastSolvedDate === null || p.lastSolvedDate === undefined)
        ) {
          updatedProblem.lastSolvedDate = new Date().toISOString();
          const { nextRevisionDate } = SREngine.calculateNextReview(
            updatedProblem.confidence,
            null,
            0
          );
          updatedProblem.nextRevisionDate = nextRevisionDate;
        }

        return updatedProblem;
      });

      return { ...state, problems: updatedProblems };
    }

    case ACTIONS.ADD_PROBLEM: {
      return { ...state, problems: [...state.problems, action.payload] };
    }

    case ACTIONS.DELETE_PROBLEM: {
      return {
        ...state,
        problems: state.problems.filter(p => p.id !== action.payload),
        selectedProblemId: state.selectedProblemId === action.payload ? null : state.selectedProblemId,
      };
    }

    case ACTIONS.UPDATE_PATTERN: {
      const updatedPatterns = state.patterns.map(pat =>
        pat.id === action.payload.id ? { ...pat, ...action.payload } : pat
      );
      return { ...state, patterns: updatedPatterns };
    }

    case ACTIONS.ADD_PATTERN: {
      return { ...state, patterns: [...state.patterns, action.payload] };
    }

    case ACTIONS.DELETE_PATTERN: {
      return {
        ...state,
        patterns: state.patterns.filter(pat => pat.id !== action.payload),
      };
    }

    case ACTIONS.UPDATE_SETTINGS: {
      return { ...state, settings: { ...state.settings, ...action.payload } };
    }

    case ACTIONS.SEED_ALL: {
      const { problems: seedProblems, patterns: seedPatterns } = action.payload;
      return {
        ...state,
        problems: seedProblems || state.problems,
        patterns: seedPatterns || state.patterns,
      };
    }

    case ACTIONS.RESET_ALL: {
      return {
        ...initialState,
        loading: false,
        problems: action.payload?.problems || [],
        patterns: action.payload?.patterns || [],
      };
    }

    case ACTIONS.FORGIVE_EASY: {
      const today = new Date();
      today.setHours(0, 0, 0, 0);

      const forgivenProblems = state.problems.map(p => {
        if (
          p.status === "Solved" &&
          p.difficulty === "Easy" &&
          p.nextRevisionDate &&
          new Date(p.nextRevisionDate) < today
        ) {
          return {
            ...p,
            nextRevisionDate: addDays(today, 7).toISOString()
          };
        }
        return p;
      });

      return { ...state, problems: forgivenProblems };
    }

    case ACTIONS.SET_STORAGE_WARNING: {
      return { ...state, storageWarning: action.payload };
    }

    case ACTIONS.TOGGLE_THEME: {
      const newTheme = state.settings.theme === 'dark' ? 'light' : 'dark';
      applyTheme(newTheme);
      return { ...state, settings: { ...state.settings, theme: newTheme } };
    }

    default:
      return state;
  }
}

// =============================================================================
// Section 5: Storage
// =============================================================================
const STORAGE_KEYS = {
  problems: 'revision-planner:problems',
  patterns: 'revision-planner:patterns',
  settings: 'revision-planner:settings',
};

async function loadFromStorage(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

async function saveToStorage(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (e) {
    console.error('Storage save failed:', e);
    return false;
  }
}

function createSeededProblems(seedData) {
  return (seedData || []).map(s => ({
    id: crypto.randomUUID(),
    lcNumber: s.lcNumber,
    name: s.name,
    url: s.url,
    category: s.category,
    difficulty: s.difficulty,
    patternTags: s.patternTags || [],
    status: "Not Started",
    confidence: 0,
    keyInsight: "",
    notes: "",
    complexity: { time: "", space: "" },
    edgeCases: "",
    revisionHistory: [],
    lastSolvedDate: null,
    nextRevisionDate: null,
    createdAt: new Date().toISOString(),
    isCustom: false,
  }));
}

function createSeededPatterns(patternData) {
  return (patternData || []).map(p => ({
    id: crypto.randomUUID(),
    name: p.name,
    description: p.description,
    codeTemplate: p.codeTemplate,
    isCustom: false,
  }));
}

// === SEED DATA (150 LeetCode Problems) ===
const SEED_DATA = [
  // Array / String (24)
  { lcNumber: 88, name: "Merge Sorted Array", url: "https://leetcode.com/problems/merge-sorted-array/", category: "Array / String", difficulty: "Easy", patternTags: ["Two Pointer"] },
  { lcNumber: 27, name: "Remove Element", url: "https://leetcode.com/problems/remove-element/", category: "Array / String", difficulty: "Easy", patternTags: ["Two Pointer"] },
  { lcNumber: 26, name: "Remove Duplicates from Sorted Array", url: "https://leetcode.com/problems/remove-duplicates-from-sorted-array/", category: "Array / String", difficulty: "Easy", patternTags: ["Two Pointer"] },
  { lcNumber: 80, name: "Remove Duplicates from Sorted Array II", url: "https://leetcode.com/problems/remove-duplicates-from-sorted-array-ii/", category: "Array / String", difficulty: "Medium", patternTags: ["Two Pointer"] },
  { lcNumber: 169, name: "Majority Element", url: "https://leetcode.com/problems/majority-element/", category: "Array / String", difficulty: "Easy", patternTags: ["HashMap Counting", "Bit Manipulation"] },
  { lcNumber: 189, name: "Rotate Array", url: "https://leetcode.com/problems/rotate-array/", category: "Array / String", difficulty: "Medium", patternTags: ["Two Pointer"] },
  { lcNumber: 121, name: "Best Time to Buy and Sell Stock", url: "https://leetcode.com/problems/best-time-to-buy-and-sell-stock/", category: "Array / String", difficulty: "Easy", patternTags: ["Kadane's"] },
  { lcNumber: 122, name: "Best Time to Buy and Sell Stock II", url: "https://leetcode.com/problems/best-time-to-buy-and-sell-stock-ii/", category: "Array / String", difficulty: "Medium", patternTags: ["Greedy"] },
  { lcNumber: 55, name: "Jump Game", url: "https://leetcode.com/problems/jump-game/", category: "Array / String", difficulty: "Medium", patternTags: ["Greedy"] },
  { lcNumber: 45, name: "Jump Game II", url: "https://leetcode.com/problems/jump-game-ii/", category: "Array / String", difficulty: "Medium", patternTags: ["Greedy"] },
  { lcNumber: 274, name: "H-Index", url: "https://leetcode.com/problems/h-index/", category: "Array / String", difficulty: "Medium", patternTags: ["Greedy + Sorting"] },
  { lcNumber: 380, name: "Insert Delete GetRandom O(1)", url: "https://leetcode.com/problems/insert-delete-getrandom-o1/", category: "Array / String", difficulty: "Medium", patternTags: ["HashMap Counting"] },
  { lcNumber: 238, name: "Product of Array Except Self", url: "https://leetcode.com/problems/product-of-array-except-self/", category: "Array / String", difficulty: "Medium", patternTags: ["Prefix Sum"] },
  { lcNumber: 134, name: "Gas Station", url: "https://leetcode.com/problems/gas-station/", category: "Array / String", difficulty: "Medium", patternTags: ["Greedy"] },
  { lcNumber: 135, name: "Candy", url: "https://leetcode.com/problems/candy/", category: "Array / String", difficulty: "Hard", patternTags: ["Greedy"] },
  { lcNumber: 42, name: "Trapping Rain Water", url: "https://leetcode.com/problems/trapping-rain-water/", category: "Array / String", difficulty: "Hard", patternTags: ["Two Pointer", "Monotonic Stack"] },
  { lcNumber: 13, name: "Roman to Integer", url: "https://leetcode.com/problems/roman-to-integer/", category: "Array / String", difficulty: "Easy", patternTags: ["HashMap Counting"] },
  { lcNumber: 12, name: "Integer to Roman", url: "https://leetcode.com/problems/integer-to-roman/", category: "Array / String", difficulty: "Medium", patternTags: ["Greedy"] },
  { lcNumber: 58, name: "Length of Last Word", url: "https://leetcode.com/problems/length-of-last-word/", category: "Array / String", difficulty: "Easy", patternTags: [] },
  { lcNumber: 14, name: "Longest Common Prefix", url: "https://leetcode.com/problems/longest-common-prefix/", category: "Array / String", difficulty: "Easy", patternTags: [] },
  { lcNumber: 151, name: "Reverse Words in a String", url: "https://leetcode.com/problems/reverse-words-in-a-string/", category: "Array / String", difficulty: "Medium", patternTags: ["Two Pointer"] },
  { lcNumber: 6, name: "Zigzag Conversion", url: "https://leetcode.com/problems/zigzag-conversion/", category: "Array / String", difficulty: "Medium", patternTags: [] },
  { lcNumber: 28, name: "Find the Index of the First Occurrence in a String", url: "https://leetcode.com/problems/find-the-index-of-the-first-occurrence-in-a-string/", category: "Array / String", difficulty: "Easy", patternTags: [] },
  { lcNumber: 68, name: "Text Justification", url: "https://leetcode.com/problems/text-justification/", category: "Array / String", difficulty: "Hard", patternTags: [] },

  // Two Pointers (5)
  { lcNumber: 125, name: "Valid Palindrome", url: "https://leetcode.com/problems/valid-palindrome/", category: "Two Pointers", difficulty: "Easy", patternTags: ["Two Pointer"] },
  { lcNumber: 392, name: "Is Subsequence", url: "https://leetcode.com/problems/is-subsequence/", category: "Two Pointers", difficulty: "Easy", patternTags: ["Two Pointer"] },
  { lcNumber: 167, name: "Two Sum II", url: "https://leetcode.com/problems/two-sum-ii-input-array-is-sorted/", category: "Two Pointers", difficulty: "Medium", patternTags: ["Two Pointer", "Binary Search"] },
  { lcNumber: 11, name: "Container With Most Water", url: "https://leetcode.com/problems/container-with-most-water/", category: "Two Pointers", difficulty: "Medium", patternTags: ["Two Pointer"] },
  { lcNumber: 15, name: "3Sum", url: "https://leetcode.com/problems/3sum/", category: "Two Pointers", difficulty: "Medium", patternTags: ["Two Pointer", "Greedy + Sorting"] },

  // Sliding Window (4)
  { lcNumber: 209, name: "Minimum Size Subarray Sum", url: "https://leetcode.com/problems/minimum-size-subarray-sum/", category: "Sliding Window", difficulty: "Medium", patternTags: ["Sliding Window"] },
  { lcNumber: 3, name: "Longest Substring Without Repeating Characters", url: "https://leetcode.com/problems/longest-substring-without-repeating-characters/", category: "Sliding Window", difficulty: "Medium", patternTags: ["Sliding Window", "HashMap Counting"] },
  { lcNumber: 30, name: "Substring with Concatenation of All Words", url: "https://leetcode.com/problems/substring-with-concatenation-of-all-words/", category: "Sliding Window", difficulty: "Hard", patternTags: ["Sliding Window", "HashMap Counting"] },
  { lcNumber: 76, name: "Minimum Window Substring", url: "https://leetcode.com/problems/minimum-window-substring/", category: "Sliding Window", difficulty: "Hard", patternTags: ["Sliding Window", "HashMap Counting"] },

  // Matrix (5)
  { lcNumber: 36, name: "Valid Sudoku", url: "https://leetcode.com/problems/valid-sudoku/", category: "Matrix", difficulty: "Medium", patternTags: ["HashMap Counting"] },
  { lcNumber: 54, name: "Spiral Matrix", url: "https://leetcode.com/problems/spiral-matrix/", category: "Matrix", difficulty: "Medium", patternTags: [] },
  { lcNumber: 48, name: "Rotate Image", url: "https://leetcode.com/problems/rotate-image/", category: "Matrix", difficulty: "Medium", patternTags: [] },
  { lcNumber: 73, name: "Set Matrix Zeroes", url: "https://leetcode.com/problems/set-matrix-zeroes/", category: "Matrix", difficulty: "Medium", patternTags: [] },
  { lcNumber: 289, name: "Game of Life", url: "https://leetcode.com/problems/game-of-life/", category: "Matrix", difficulty: "Medium", patternTags: [] },

  // Hashmap (9)
  { lcNumber: 383, name: "Ransom Note", url: "https://leetcode.com/problems/ransom-note/", category: "Hashmap", difficulty: "Easy", patternTags: ["HashMap Counting"] },
  { lcNumber: 205, name: "Isomorphic Strings", url: "https://leetcode.com/problems/isomorphic-strings/", category: "Hashmap", difficulty: "Easy", patternTags: ["HashMap Counting"] },
  { lcNumber: 290, name: "Word Pattern", url: "https://leetcode.com/problems/word-pattern/", category: "Hashmap", difficulty: "Easy", patternTags: ["HashMap Counting"] },
  { lcNumber: 242, name: "Valid Anagram", url: "https://leetcode.com/problems/valid-anagram/", category: "Hashmap", difficulty: "Easy", patternTags: ["HashMap Counting", "Greedy + Sorting"] },
  { lcNumber: 49, name: "Group Anagrams", url: "https://leetcode.com/problems/group-anagrams/", category: "Hashmap", difficulty: "Medium", patternTags: ["HashMap Counting", "Greedy + Sorting"] },
  { lcNumber: 1, name: "Two Sum", url: "https://leetcode.com/problems/two-sum/", category: "Hashmap", difficulty: "Easy", patternTags: ["HashMap Counting"] },
  { lcNumber: 202, name: "Happy Number", url: "https://leetcode.com/problems/happy-number/", category: "Hashmap", difficulty: "Easy", patternTags: ["Fast & Slow Pointer", "HashMap Counting"] },
  { lcNumber: 219, name: "Contains Duplicate II", url: "https://leetcode.com/problems/contains-duplicate-ii/", category: "Hashmap", difficulty: "Easy", patternTags: ["Sliding Window", "HashMap Counting"] },
  { lcNumber: 128, name: "Longest Consecutive Sequence", url: "https://leetcode.com/problems/longest-consecutive-sequence/", category: "Hashmap", difficulty: "Medium", patternTags: ["HashMap Counting"] },

  // Intervals (4)
  { lcNumber: 228, name: "Summary Ranges", url: "https://leetcode.com/problems/summary-ranges/", category: "Intervals", difficulty: "Easy", patternTags: [] },
  { lcNumber: 56, name: "Merge Intervals", url: "https://leetcode.com/problems/merge-intervals/", category: "Intervals", difficulty: "Medium", patternTags: ["Interval Merge", "Greedy + Sorting"] },
  { lcNumber: 57, name: "Insert Interval", url: "https://leetcode.com/problems/insert-interval/", category: "Intervals", difficulty: "Medium", patternTags: ["Interval Merge"] },
  { lcNumber: 452, name: "Minimum Number of Arrows to Burst Balloons", url: "https://leetcode.com/problems/minimum-number-of-arrows-to-burst-balloons/", category: "Intervals", difficulty: "Medium", patternTags: ["Interval Merge", "Greedy + Sorting"] },

  // Stack (5)
  { lcNumber: 20, name: "Valid Parentheses", url: "https://leetcode.com/problems/valid-parentheses/", category: "Stack", difficulty: "Easy", patternTags: [] },
  { lcNumber: 71, name: "Simplify Path", url: "https://leetcode.com/problems/simplify-path/", category: "Stack", difficulty: "Medium", patternTags: [] },
  { lcNumber: 155, name: "Min Stack", url: "https://leetcode.com/problems/min-stack/", category: "Stack", difficulty: "Medium", patternTags: [] },
  { lcNumber: 150, name: "Evaluate Reverse Polish Notation", url: "https://leetcode.com/problems/evaluate-reverse-polish-notation/", category: "Stack", difficulty: "Medium", patternTags: [] },
  { lcNumber: 224, name: "Basic Calculator", url: "https://leetcode.com/problems/basic-calculator/", category: "Stack", difficulty: "Hard", patternTags: [] },

  // Linked List (11)
  { lcNumber: 141, name: "Linked List Cycle", url: "https://leetcode.com/problems/linked-list-cycle/", category: "Linked List", difficulty: "Easy", patternTags: ["Fast & Slow Pointer"] },
  { lcNumber: 2, name: "Add Two Numbers", url: "https://leetcode.com/problems/add-two-numbers/", category: "Linked List", difficulty: "Medium", patternTags: ["Linked List Manipulation"] },
  { lcNumber: 21, name: "Merge Two Sorted Lists", url: "https://leetcode.com/problems/merge-two-sorted-lists/", category: "Linked List", difficulty: "Easy", patternTags: ["Linked List Manipulation"] },
  { lcNumber: 138, name: "Copy List with Random Pointer", url: "https://leetcode.com/problems/copy-list-with-random-pointer/", category: "Linked List", difficulty: "Medium", patternTags: ["HashMap Counting", "Linked List Manipulation"] },
  { lcNumber: 92, name: "Reverse Linked List II", url: "https://leetcode.com/problems/reverse-linked-list-ii/", category: "Linked List", difficulty: "Medium", patternTags: ["Linked List Manipulation"] },
  { lcNumber: 25, name: "Reverse Nodes in k-Group", url: "https://leetcode.com/problems/reverse-nodes-in-k-group/", category: "Linked List", difficulty: "Hard", patternTags: ["Linked List Manipulation"] },
  { lcNumber: 19, name: "Remove Nth Node From End of List", url: "https://leetcode.com/problems/remove-nth-node-from-end-of-list/", category: "Linked List", difficulty: "Medium", patternTags: ["Two Pointer", "Linked List Manipulation"] },
  { lcNumber: 82, name: "Remove Duplicates from Sorted List II", url: "https://leetcode.com/problems/remove-duplicates-from-sorted-list-ii/", category: "Linked List", difficulty: "Medium", patternTags: ["Linked List Manipulation"] },
  { lcNumber: 61, name: "Rotate List", url: "https://leetcode.com/problems/rotate-list/", category: "Linked List", difficulty: "Medium", patternTags: ["Linked List Manipulation"] },
  { lcNumber: 86, name: "Partition List", url: "https://leetcode.com/problems/partition-list/", category: "Linked List", difficulty: "Medium", patternTags: ["Linked List Manipulation"] },
  { lcNumber: 146, name: "LRU Cache", url: "https://leetcode.com/problems/lru-cache/", category: "Linked List", difficulty: "Medium", patternTags: ["HashMap Counting", "Linked List Manipulation"] },

  // Binary Tree General (14)
  { lcNumber: 104, name: "Maximum Depth of Binary Tree", url: "https://leetcode.com/problems/maximum-depth-of-binary-tree/", category: "Binary Tree General", difficulty: "Easy", patternTags: ["Tree Recursion"] },
  { lcNumber: 100, name: "Same Tree", url: "https://leetcode.com/problems/same-tree/", category: "Binary Tree General", difficulty: "Easy", patternTags: ["Tree Recursion"] },
  { lcNumber: 226, name: "Invert Binary Tree", url: "https://leetcode.com/problems/invert-binary-tree/", category: "Binary Tree General", difficulty: "Easy", patternTags: ["Tree Recursion"] },
  { lcNumber: 101, name: "Symmetric Tree", url: "https://leetcode.com/problems/symmetric-tree/", category: "Binary Tree General", difficulty: "Easy", patternTags: ["Tree Recursion"] },
  { lcNumber: 105, name: "Construct Binary Tree from Preorder and Inorder Traversal", url: "https://leetcode.com/problems/construct-binary-tree-from-preorder-and-inorder-traversal/", category: "Binary Tree General", difficulty: "Medium", patternTags: ["Tree Recursion", "Divide & Conquer"] },
  { lcNumber: 106, name: "Construct Binary Tree from Inorder and Postorder Traversal", url: "https://leetcode.com/problems/construct-binary-tree-from-inorder-and-postorder-traversal/", category: "Binary Tree General", difficulty: "Medium", patternTags: ["Tree Recursion", "Divide & Conquer"] },
  { lcNumber: 117, name: "Populating Next Right Pointers in Each Node II", url: "https://leetcode.com/problems/populating-next-right-pointers-in-each-node-ii/", category: "Binary Tree General", difficulty: "Medium", patternTags: ["Level Order BFS"] },
  { lcNumber: 114, name: "Flatten Binary Tree to Linked List", url: "https://leetcode.com/problems/flatten-binary-tree-to-linked-list/", category: "Binary Tree General", difficulty: "Medium", patternTags: ["Tree Recursion"] },
  { lcNumber: 112, name: "Path Sum", url: "https://leetcode.com/problems/path-sum/", category: "Binary Tree General", difficulty: "Easy", patternTags: ["Tree Recursion", "DFS"] },
  { lcNumber: 129, name: "Sum Root to Leaf Numbers", url: "https://leetcode.com/problems/sum-root-to-leaf-numbers/", category: "Binary Tree General", difficulty: "Medium", patternTags: ["Tree Recursion", "DFS"] },
  { lcNumber: 124, name: "Binary Tree Maximum Path Sum", url: "https://leetcode.com/problems/binary-tree-maximum-path-sum/", category: "Binary Tree General", difficulty: "Hard", patternTags: ["Tree Recursion", "DP Memo"] },
  { lcNumber: 173, name: "Binary Search Tree Iterator", url: "https://leetcode.com/problems/binary-search-tree-iterator/", category: "Binary Tree General", difficulty: "Medium", patternTags: [] },
  { lcNumber: 222, name: "Count Complete Tree Nodes", url: "https://leetcode.com/problems/count-complete-tree-nodes/", category: "Binary Tree General", difficulty: "Easy", patternTags: ["Binary Search", "Tree Recursion"] },
  { lcNumber: 236, name: "Lowest Common Ancestor of a Binary Tree", url: "https://leetcode.com/problems/lowest-common-ancestor-of-a-binary-tree/", category: "Binary Tree General", difficulty: "Medium", patternTags: ["Tree Recursion", "DFS"] },

  // Binary Tree BFS (4)
  { lcNumber: 199, name: "Binary Tree Right Side View", url: "https://leetcode.com/problems/binary-tree-right-side-view/", category: "Binary Tree BFS", difficulty: "Medium", patternTags: ["Level Order BFS"] },
  { lcNumber: 637, name: "Average of Levels in Binary Tree", url: "https://leetcode.com/problems/average-of-levels-in-binary-tree/", category: "Binary Tree BFS", difficulty: "Easy", patternTags: ["Level Order BFS"] },
  { lcNumber: 102, name: "Binary Tree Level Order Traversal", url: "https://leetcode.com/problems/binary-tree-level-order-traversal/", category: "Binary Tree BFS", difficulty: "Medium", patternTags: ["Level Order BFS"] },
  { lcNumber: 103, name: "Binary Tree Zigzag Level Order Traversal", url: "https://leetcode.com/problems/binary-tree-zigzag-level-order-traversal/", category: "Binary Tree BFS", difficulty: "Medium", patternTags: ["Level Order BFS"] },

  // Binary Search Tree (3)
  { lcNumber: 530, name: "Minimum Absolute Difference in BST", url: "https://leetcode.com/problems/minimum-absolute-difference-in-bst/", category: "Binary Search Tree", difficulty: "Easy", patternTags: ["Tree Recursion", "DFS"] },
  { lcNumber: 230, name: "Kth Smallest Element in a BST", url: "https://leetcode.com/problems/kth-smallest-element-in-a-bst/", category: "Binary Search Tree", difficulty: "Medium", patternTags: ["Tree Recursion", "DFS"] },
  { lcNumber: 98, name: "Validate Binary Search Tree", url: "https://leetcode.com/problems/validate-binary-search-tree/", category: "Binary Search Tree", difficulty: "Medium", patternTags: ["Tree Recursion", "DFS"] },

  // Graph General (6)
  { lcNumber: 200, name: "Number of Islands", url: "https://leetcode.com/problems/number-of-islands/", category: "Graph General", difficulty: "Medium", patternTags: ["DFS", "BFS"] },
  { lcNumber: 130, name: "Surrounded Regions", url: "https://leetcode.com/problems/surrounded-regions/", category: "Graph General", difficulty: "Medium", patternTags: ["DFS", "BFS"] },
  { lcNumber: 133, name: "Clone Graph", url: "https://leetcode.com/problems/clone-graph/", category: "Graph General", difficulty: "Medium", patternTags: ["DFS", "BFS", "HashMap Counting"] },
  { lcNumber: 399, name: "Evaluate Division", url: "https://leetcode.com/problems/evaluate-division/", category: "Graph General", difficulty: "Medium", patternTags: ["DFS", "BFS"] },
  { lcNumber: 207, name: "Course Schedule", url: "https://leetcode.com/problems/course-schedule/", category: "Graph General", difficulty: "Medium", patternTags: ["Topological Sort", "BFS"] },
  { lcNumber: 210, name: "Course Schedule II", url: "https://leetcode.com/problems/course-schedule-ii/", category: "Graph General", difficulty: "Medium", patternTags: ["Topological Sort", "BFS"] },

  // Graph BFS (3)
  { lcNumber: 909, name: "Snakes and Ladders", url: "https://leetcode.com/problems/snakes-and-ladders/", category: "Graph BFS", difficulty: "Medium", patternTags: ["BFS"] },
  { lcNumber: 433, name: "Minimum Genetic Mutation", url: "https://leetcode.com/problems/minimum-genetic-mutation/", category: "Graph BFS", difficulty: "Medium", patternTags: ["BFS"] },
  { lcNumber: 127, name: "Word Ladder", url: "https://leetcode.com/problems/word-ladder/", category: "Graph BFS", difficulty: "Hard", patternTags: ["BFS"] },

  // Trie (3)
  { lcNumber: 208, name: "Implement Trie (Prefix Tree)", url: "https://leetcode.com/problems/implement-trie-prefix-tree/", category: "Trie", difficulty: "Medium", patternTags: ["Trie"] },
  { lcNumber: 211, name: "Design Add and Search Words Data Structure", url: "https://leetcode.com/problems/design-add-and-search-words-data-structure/", category: "Trie", difficulty: "Medium", patternTags: ["Trie", "DFS"] },
  { lcNumber: 212, name: "Word Search II", url: "https://leetcode.com/problems/word-search-ii/", category: "Trie", difficulty: "Hard", patternTags: ["Trie", "Backtracking"] },

  // Backtracking (7)
  { lcNumber: 17, name: "Letter Combinations of a Phone Number", url: "https://leetcode.com/problems/letter-combinations-of-a-phone-number/", category: "Backtracking", difficulty: "Medium", patternTags: ["Backtracking"] },
  { lcNumber: 77, name: "Combinations", url: "https://leetcode.com/problems/combinations/", category: "Backtracking", difficulty: "Medium", patternTags: ["Backtracking"] },
  { lcNumber: 46, name: "Permutations", url: "https://leetcode.com/problems/permutations/", category: "Backtracking", difficulty: "Medium", patternTags: ["Backtracking"] },
  { lcNumber: 39, name: "Combination Sum", url: "https://leetcode.com/problems/combination-sum/", category: "Backtracking", difficulty: "Medium", patternTags: ["Backtracking"] },
  { lcNumber: 52, name: "N-Queens II", url: "https://leetcode.com/problems/n-queens-ii/", category: "Backtracking", difficulty: "Hard", patternTags: ["Backtracking"] },
  { lcNumber: 22, name: "Generate Parentheses", url: "https://leetcode.com/problems/generate-parentheses/", category: "Backtracking", difficulty: "Medium", patternTags: ["Backtracking"] },
  { lcNumber: 79, name: "Word Search", url: "https://leetcode.com/problems/word-search/", category: "Backtracking", difficulty: "Medium", patternTags: ["Backtracking", "DFS"] },

  // Divide & Conquer (4)
  { lcNumber: 108, name: "Convert Sorted Array to Binary Search Tree", url: "https://leetcode.com/problems/convert-sorted-array-to-binary-search-tree/", category: "Divide & Conquer", difficulty: "Easy", patternTags: ["Divide & Conquer", "Tree Recursion"] },
  { lcNumber: 148, name: "Sort List", url: "https://leetcode.com/problems/sort-list/", category: "Divide & Conquer", difficulty: "Medium", patternTags: ["Divide & Conquer"] },
  { lcNumber: 427, name: "Construct Quad Tree", url: "https://leetcode.com/problems/construct-quad-tree/", category: "Divide & Conquer", difficulty: "Medium", patternTags: ["Divide & Conquer"] },
  { lcNumber: 23, name: "Merge k Sorted Lists", url: "https://leetcode.com/problems/merge-k-sorted-lists/", category: "Divide & Conquer", difficulty: "Hard", patternTags: ["Divide & Conquer", "Heap Top-K"] },

  // Kadane's Algorithm (2)
  { lcNumber: 53, name: "Maximum Subarray", url: "https://leetcode.com/problems/maximum-subarray/", category: "Kadane's Algorithm", difficulty: "Medium", patternTags: ["Kadane's"] },
  { lcNumber: 918, name: "Maximum Sum Circular Subarray", url: "https://leetcode.com/problems/maximum-sum-circular-subarray/", category: "Kadane's Algorithm", difficulty: "Medium", patternTags: ["Kadane's"] },

  // Binary Search (7)
  { lcNumber: 35, name: "Search Insert Position", url: "https://leetcode.com/problems/search-insert-position/", category: "Binary Search", difficulty: "Easy", patternTags: ["Binary Search"] },
  { lcNumber: 74, name: "Search a 2D Matrix", url: "https://leetcode.com/problems/search-a-2d-matrix/", category: "Binary Search", difficulty: "Medium", patternTags: ["Binary Search"] },
  { lcNumber: 162, name: "Find Peak Element", url: "https://leetcode.com/problems/find-peak-element/", category: "Binary Search", difficulty: "Medium", patternTags: ["Binary Search"] },
  { lcNumber: 33, name: "Search in Rotated Sorted Array", url: "https://leetcode.com/problems/search-in-rotated-sorted-array/", category: "Binary Search", difficulty: "Medium", patternTags: ["Binary Search"] },
  { lcNumber: 34, name: "Find First and Last Position of Element in Sorted Array", url: "https://leetcode.com/problems/find-first-and-last-position-of-element-in-sorted-array/", category: "Binary Search", difficulty: "Medium", patternTags: ["Binary Search"] },
  { lcNumber: 153, name: "Find Minimum in Rotated Sorted Array", url: "https://leetcode.com/problems/find-minimum-in-rotated-sorted-array/", category: "Binary Search", difficulty: "Medium", patternTags: ["Binary Search"] },
  { lcNumber: 4, name: "Median of Two Sorted Arrays", url: "https://leetcode.com/problems/median-of-two-sorted-arrays/", category: "Binary Search", difficulty: "Hard", patternTags: ["Binary Search"] },

  // Heap (4)
  { lcNumber: 215, name: "Kth Largest Element in an Array", url: "https://leetcode.com/problems/kth-largest-element-in-an-array/", category: "Heap", difficulty: "Medium", patternTags: ["Heap Top-K", "Quick Select"] },
  { lcNumber: 502, name: "IPO", url: "https://leetcode.com/problems/ipo/", category: "Heap", difficulty: "Hard", patternTags: ["Heap Top-K", "Greedy"] },
  { lcNumber: 373, name: "Find K Pairs with Smallest Sums", url: "https://leetcode.com/problems/find-k-pairs-with-smallest-sums/", category: "Heap", difficulty: "Medium", patternTags: ["Heap Top-K"] },
  { lcNumber: 295, name: "Find Median from Data Stream", url: "https://leetcode.com/problems/find-median-from-data-stream/", category: "Heap", difficulty: "Hard", patternTags: ["Heap Top-K"] },

  // Bit Manipulation (6)
  { lcNumber: 67, name: "Add Binary", url: "https://leetcode.com/problems/add-binary/", category: "Bit Manipulation", difficulty: "Easy", patternTags: ["Bit Manipulation"] },
  { lcNumber: 190, name: "Reverse Bits", url: "https://leetcode.com/problems/reverse-bits/", category: "Bit Manipulation", difficulty: "Easy", patternTags: ["Bit Manipulation"] },
  { lcNumber: 191, name: "Number of 1 Bits", url: "https://leetcode.com/problems/number-of-1-bits/", category: "Bit Manipulation", difficulty: "Easy", patternTags: ["Bit Manipulation"] },
  { lcNumber: 136, name: "Single Number", url: "https://leetcode.com/problems/single-number/", category: "Bit Manipulation", difficulty: "Easy", patternTags: ["Bit Manipulation"] },
  { lcNumber: 137, name: "Single Number II", url: "https://leetcode.com/problems/single-number-ii/", category: "Bit Manipulation", difficulty: "Medium", patternTags: ["Bit Manipulation"] },
  { lcNumber: 201, name: "Bitwise AND of Numbers Range", url: "https://leetcode.com/problems/bitwise-and-of-numbers-range/", category: "Bit Manipulation", difficulty: "Medium", patternTags: ["Bit Manipulation"] },

  // Math (6)
  { lcNumber: 9, name: "Palindrome Number", url: "https://leetcode.com/problems/palindrome-number/", category: "Math", difficulty: "Easy", patternTags: [] },
  { lcNumber: 66, name: "Plus One", url: "https://leetcode.com/problems/plus-one/", category: "Math", difficulty: "Easy", patternTags: [] },
  { lcNumber: 172, name: "Factorial Trailing Zeroes", url: "https://leetcode.com/problems/factorial-trailing-zeroes/", category: "Math", difficulty: "Medium", patternTags: [] },
  { lcNumber: 69, name: "Sqrt(x)", url: "https://leetcode.com/problems/sqrtx/", category: "Math", difficulty: "Easy", patternTags: ["Binary Search"] },
  { lcNumber: 50, name: "Pow(x, n)", url: "https://leetcode.com/problems/powx-n/", category: "Math", difficulty: "Medium", patternTags: ["Divide & Conquer"] },
  { lcNumber: 149, name: "Max Points on a Line", url: "https://leetcode.com/problems/max-points-on-a-line/", category: "Math", difficulty: "Hard", patternTags: ["HashMap Counting"] },

  // 1D DP (5)
  { lcNumber: 70, name: "Climbing Stairs", url: "https://leetcode.com/problems/climbing-stairs/", category: "1D DP", difficulty: "Easy", patternTags: ["DP Tabulation"] },
  { lcNumber: 198, name: "House Robber", url: "https://leetcode.com/problems/house-robber/", category: "1D DP", difficulty: "Medium", patternTags: ["DP Tabulation"] },
  { lcNumber: 139, name: "Word Break", url: "https://leetcode.com/problems/word-break/", category: "1D DP", difficulty: "Medium", patternTags: ["DP Tabulation", "DP Memo"] },
  { lcNumber: 322, name: "Coin Change", url: "https://leetcode.com/problems/coin-change/", category: "1D DP", difficulty: "Medium", patternTags: ["DP Tabulation"] },
  { lcNumber: 300, name: "Longest Increasing Subsequence", url: "https://leetcode.com/problems/longest-increasing-subsequence/", category: "1D DP", difficulty: "Medium", patternTags: ["DP Tabulation", "Binary Search"] },

  // Multidimensional DP (9)
  { lcNumber: 120, name: "Triangle", url: "https://leetcode.com/problems/triangle/", category: "Multidimensional DP", difficulty: "Medium", patternTags: ["DP Grid"] },
  { lcNumber: 64, name: "Minimum Path Sum", url: "https://leetcode.com/problems/minimum-path-sum/", category: "Multidimensional DP", difficulty: "Medium", patternTags: ["DP Grid"] },
  { lcNumber: 63, name: "Unique Paths II", url: "https://leetcode.com/problems/unique-paths-ii/", category: "Multidimensional DP", difficulty: "Medium", patternTags: ["DP Grid"] },
  { lcNumber: 5, name: "Longest Palindromic Substring", url: "https://leetcode.com/problems/longest-palindromic-substring/", category: "Multidimensional DP", difficulty: "Medium", patternTags: ["DP Strings"] },
  { lcNumber: 97, name: "Interleaving String", url: "https://leetcode.com/problems/interleaving-string/", category: "Multidimensional DP", difficulty: "Medium", patternTags: ["DP Strings"] },
  { lcNumber: 72, name: "Edit Distance", url: "https://leetcode.com/problems/edit-distance/", category: "Multidimensional DP", difficulty: "Medium", patternTags: ["DP Strings"] },
  { lcNumber: 123, name: "Best Time to Buy and Sell Stock III", url: "https://leetcode.com/problems/best-time-to-buy-and-sell-stock-iii/", category: "Multidimensional DP", difficulty: "Hard", patternTags: ["DP Subsequences"] },
  { lcNumber: 188, name: "Best Time to Buy and Sell Stock IV", url: "https://leetcode.com/problems/best-time-to-buy-and-sell-stock-iv/", category: "Multidimensional DP", difficulty: "Hard", patternTags: ["DP Subsequences"] },
  { lcNumber: 221, name: "Maximal Square", url: "https://leetcode.com/problems/maximal-square/", category: "Multidimensional DP", difficulty: "Medium", patternTags: ["DP Grid"] },
]

// === PATTERN DATA (31 DSA Patterns) ===
const PATTERN_DATA = [
  {
    name: "Two Pointer",
    description: "Use two pointers from opposite ends or moving in the same direction to find pairs or partition arrays in O(n). Ideal for sorted arrays when you need to avoid the O(n²) brute force.",
    codeTemplate: `def two_pointer(arr):
    left, right = 0, len(arr) - 1
    result = []
    while left < right:
        current = arr[left] + arr[right]
        if current == target:
            result.append((left, right))
            left += 1
            right -= 1
        elif current < target:
            left += 1
        else:
            right -= 1
    return result`
  },
  {
    name: "Sliding Window",
    description: "Maintain a variable-size or fixed-size window over a sequence to find a contiguous subarray or substring satisfying a condition in O(n). Shrink from the left when the window becomes invalid.",
    codeTemplate: `def sliding_window(arr, k):
    left = 0
    window_sum = 0
    best = float('-inf')
    for right in range(len(arr)):
        window_sum += arr[right]
        while window_sum > k:   # shrink condition
            window_sum -= arr[left]
            left += 1
        best = max(best, right - left + 1)
    return best`
  },
  {
    name: "Fast & Slow Pointer",
    description: "Use two pointers advancing at different speeds to detect cycles, find the middle of a linked list, or locate the entry point of a cycle in O(n) time and O(1) space.",
    codeTemplate: `def fast_slow(head):
    slow = head
    fast = head
    while fast and fast.next:
        slow = slow.next
        fast = fast.next.next
        if slow == fast:        # cycle detected
            return True
    return False                # no cycle

def find_middle(head):
    slow = fast = head
    while fast and fast.next:
        slow = slow.next
        fast = fast.next.next
    return slow`
  },
  {
    name: "Binary Search",
    description: "Halve the search space on sorted or monotonic data each step, achieving O(log n) lookup. Classic pattern for searching sorted arrays, rotated arrays, and boundary finding.",
    codeTemplate: `def binary_search(arr, target):
    lo, hi = 0, len(arr) - 1
    while lo <= hi:
        mid = lo + (hi - lo) // 2
        if arr[mid] == target:
            return mid
        elif arr[mid] < target:
            lo = mid + 1
        else:
            hi = mid - 1
    return -1`
  },
  {
    name: "Binary Search on Answer",
    description: "Binary search over the answer space rather than the input array, using a feasibility predicate to decide which half to keep. Useful when the answer is monotonic (larger/smaller is easier/harder).",
    codeTemplate: `def binary_search_on_answer(data):
    def feasible(mid):
        # return True if mid is achievable
        return True

    lo, hi = min_possible, max_possible
    while lo < hi:
        mid = lo + (hi - lo) // 2
        if feasible(mid):
            hi = mid       # or lo = mid + 1 depending on direction
        else:
            lo = mid + 1
    return lo`
  },
  {
    name: "Monotonic Stack",
    description: "Maintain a stack whose elements are strictly increasing or decreasing to find next greater/smaller elements in O(n). Each element is pushed and popped at most once.",
    codeTemplate: `def next_greater(arr):
    n = len(arr)
    result = [-1] * n
    stack = []              # stores indices
    for i in range(n):
        while stack and arr[stack[-1]] < arr[i]:
            idx = stack.pop()
            result[idx] = arr[i]
        stack.append(i)
    return result`
  },
  {
    name: "Monotonic Queue",
    description: "Use a deque that maintains a monotonically ordered sequence of indices to answer sliding window max/min queries in O(n) amortized, removing elements outside the window from the front.",
    codeTemplate: `from collections import deque

def sliding_window_max(nums, k):
    dq = deque()            # stores indices, front = max
    result = []
    for i, val in enumerate(nums):
        while dq and nums[dq[-1]] < val:
            dq.pop()
        dq.append(i)
        if dq[0] < i - k + 1:
            dq.popleft()
        if i >= k - 1:
            result.append(nums[dq[0]])
    return result`
  },
  {
    name: "BFS",
    description: "Explore a graph level by level using a queue, guaranteeing shortest path in unweighted graphs. Use a visited set to avoid re-processing nodes in O(V + E) time.",
    codeTemplate: `from collections import deque

def bfs(graph, start):
    visited = {start}
    queue = deque([start])
    while queue:
        node = queue.popleft()
        for neighbor in graph[node]:
            if neighbor not in visited:
                visited.add(neighbor)
                queue.append(neighbor)
    return visited`
  },
  {
    name: "DFS",
    description: "Explore as deep as possible down each branch before backtracking. Useful for connected components, path finding, and cycle detection in O(V + E) time.",
    codeTemplate: `def dfs(graph, start, visited=None):
    if visited is None:
        visited = set()
    visited.add(start)
    for neighbor in graph[start]:
        if neighbor not in visited:
            dfs(graph, neighbor, visited)
    return visited

def dfs_iterative(graph, start):
    visited, stack = set(), [start]
    while stack:
        node = stack.pop()
        if node not in visited:
            visited.add(node)
            stack.extend(graph[node])
    return visited`
  },
  {
    name: "Topological Sort",
    description: "Order nodes in a directed acyclic graph so every edge points forward. Kahn's algorithm uses in-degree counts and a queue to produce a valid ordering or detect cycles.",
    codeTemplate: `from collections import deque

def topo_sort(n, edges):
    graph = [[] for _ in range(n)]
    indegree = [0] * n
    for u, v in edges:
        graph[u].append(v)
        indegree[v] += 1
    queue = deque(i for i in range(n) if indegree[i] == 0)
    order = []
    while queue:
        node = queue.popleft()
        order.append(node)
        for nei in graph[node]:
            indegree[nei] -= 1
            if indegree[nei] == 0:
                queue.append(nei)
    return order if len(order) == n else []`
  },
  {
    name: "Union Find",
    description: "Efficiently track disjoint sets for dynamic connectivity queries. Path compression and union by rank keep find/union near O(1) amortized, ideal for Kruskal's MST and cycle detection.",
    codeTemplate: `class UnionFind:
    def __init__(self, n):
        self.parent = list(range(n))
        self.rank = [0] * n

    def find(self, x):
        if self.parent[x] != x:
            self.parent[x] = self.find(self.parent[x])  # path compression
        return self.parent[x]

    def union(self, x, y):
        px, py = self.find(x), self.find(y)
        if px == py:
            return False
        if self.rank[px] < self.rank[py]:
            px, py = py, px
        self.parent[py] = px
        if self.rank[px] == self.rank[py]:
            self.rank[px] += 1
        return True`
  },
  {
    name: "Trie",
    description: "A prefix tree that stores strings character by character, enabling O(m) insert, search, and prefix queries where m is the word length. Ideal for autocomplete and word search problems.",
    codeTemplate: `class TrieNode:
    def __init__(self):
        self.children = {}
        self.is_end = False

class Trie:
    def __init__(self):
        self.root = TrieNode()

    def insert(self, word):
        node = self.root
        for ch in word:
            node = node.children.setdefault(ch, TrieNode())
        node.is_end = True

    def search(self, word):
        node = self.root
        for ch in word:
            if ch not in node.children:
                return False
            node = node.children[ch]
        return node.is_end`
  },
  {
    name: "Backtracking",
    description: "Incrementally build candidates and abandon (prune) a path as soon as it cannot lead to a valid solution. Used for permutations, combinations, subsets, and constraint satisfaction problems.",
    codeTemplate: `def backtrack(path, choices, result):
    if is_complete(path):
        result.append(path[:])
        return
    for choice in choices:
        if not is_valid(path, choice):
            continue
        path.append(choice)           # make choice
        backtrack(path, choices, result)
        path.pop()                    # undo choice

result = []
backtrack([], initial_choices, result)
return result`
  },
  {
    name: "Greedy",
    description: "Make the locally optimal choice at each step, trusting that the cumulative effect yields the global optimum. Works when the problem exhibits the greedy-choice property and optimal substructure.",
    codeTemplate: `def greedy(items):
    # Sort or prioritize items if needed
    items.sort(key=lambda x: x.priority)
    result = []
    resource = initial_resource
    for item in items:
        if can_take(item, resource):
            result.append(item)
            resource = update_resource(resource, item)
    return result`
  },
  {
    name: "Greedy + Sorting",
    description: "Sort the input by a key that exposes the optimal greedy order, then sweep through making locally optimal decisions. Sorting typically costs O(n log n) which dominates the linear sweep.",
    codeTemplate: `def greedy_with_sort(intervals):
    # Sort by end time (or start, or ratio, depending on problem)
    intervals.sort(key=lambda x: x[1])
    count = 0
    last_end = float('-inf')
    for start, end in intervals:
        if start >= last_end:
            count += 1
            last_end = end
    return count`
  },
  {
    name: "Kadane's",
    description: "Find the maximum sum contiguous subarray in O(n) by tracking the best sum ending at each position. Extend the previous subarray if it helps; otherwise start fresh.",
    codeTemplate: `def kadanes(nums):
    if not nums:
        return 0
    cur_sum = max_sum = nums[0]
    for num in nums[1:]:
        cur_sum = max(num, cur_sum + num)
        max_sum = max(max_sum, cur_sum)
    return max_sum`
  },
  {
    name: "Prefix Sum",
    description: "Precompute cumulative sums so any range sum query can be answered in O(1) after O(n) preprocessing. Extend with a hashmap to find subarrays with a target sum.",
    codeTemplate: `def prefix_sum(nums):
    prefix = [0]
    for num in nums:
        prefix.append(prefix[-1] + num)
    # range sum [l, r] (0-indexed, inclusive)
    def range_query(l, r):
        return prefix[r + 1] - prefix[l]
    return range_query

def subarray_sum_k(nums, k):
    from collections import defaultdict
    count_map = defaultdict(int)
    count_map[0] = 1
    total = result = 0
    for num in nums:
        total += num
        result += count_map[total - k]
        count_map[total] += 1
    return result`
  },
  {
    name: "HashMap Counting",
    description: "Use a dictionary or Counter to tally frequencies or check for existence/duplicates in O(n) time and O(k) space where k is the number of distinct elements.",
    codeTemplate: `from collections import Counter, defaultdict

def count_approach(arr):
    count = Counter(arr)
    # check frequency
    for val, freq in count.items():
        if freq > threshold:
            process(val)

def two_sum(nums, target):
    seen = {}
    for i, num in enumerate(nums):
        complement = target - num
        if complement in seen:
            return [seen[complement], i]
        seen[num] = i
    return []`
  },
  {
    name: "Interval Merge",
    description: "Sort intervals by start time, then greedily merge overlapping ones in O(n log n). Useful for calendar scheduling, interval coverage, and range union problems.",
    codeTemplate: `def merge_intervals(intervals):
    if not intervals:
        return []
    intervals.sort(key=lambda x: x[0])
    merged = [intervals[0]]
    for start, end in intervals[1:]:
        if start <= merged[-1][1]:
            merged[-1][1] = max(merged[-1][1], end)
        else:
            merged.append([start, end])
    return merged`
  },
  {
    name: "Linked List Manipulation",
    description: "Rewire node pointers to reverse, merge, split, or reorder linked lists in O(n) time and O(1) space. Always track prev, curr, and next before overwriting links.",
    codeTemplate: `def reverse_list(head):
    prev, curr = None, head
    while curr:
        nxt = curr.next
        curr.next = prev
        prev = curr
        curr = nxt
    return prev

def merge_two_sorted(l1, l2):
    dummy = ListNode(0)
    curr = dummy
    while l1 and l2:
        if l1.val <= l2.val:
            curr.next, l1 = l1, l1.next
        else:
            curr.next, l2 = l2, l2.next
        curr = curr.next
    curr.next = l1 or l2
    return dummy.next`
  },
  {
    name: "Tree Recursion",
    description: "Decompose tree problems by recursing into left and right subtrees, then combining their results at the current node. Most tree problems reduce to a single post-order or pre-order pass.",
    codeTemplate: `def solve(node):
    if not node:
        return base_value      # base case
    left_result  = solve(node.left)
    right_result = solve(node.right)
    # combine results with current node
    return combine(node.val, left_result, right_result)

def max_depth(root):
    if not root:
        return 0
    return 1 + max(max_depth(root.left), max_depth(root.right))`
  },
  {
    name: "Level Order BFS",
    description: "Process a tree level by level using a queue and snapshot the queue length at each level. Useful for level averages, zigzag traversal, and right-side view problems.",
    codeTemplate: `from collections import deque

def level_order(root):
    if not root:
        return []
    result = []
    queue = deque([root])
    while queue:
        level_size = len(queue)
        level = []
        for _ in range(level_size):
            node = queue.popleft()
            level.append(node.val)
            if node.left:  queue.append(node.left)
            if node.right: queue.append(node.right)
        result.append(level)
    return result`
  },
  {
    name: "Divide & Conquer",
    description: "Recursively split a problem into independent subproblems, solve each, and merge the results. Classic uses include merge sort, quick sort, and counting inversions in O(n log n).",
    codeTemplate: `def divide_and_conquer(arr, lo, hi):
    if lo >= hi:
        return base_case(arr, lo)   # single element
    mid = lo + (hi - lo) // 2
    left_result  = divide_and_conquer(arr, lo, mid)
    right_result = divide_and_conquer(arr, mid + 1, hi)
    return merge(left_result, right_result)

def merge_sort(arr, lo, hi):
    if lo >= hi:
        return
    mid = (lo + hi) // 2
    merge_sort(arr, lo, mid)
    merge_sort(arr, mid + 1, hi)
    merge(arr, lo, mid, hi)`
  },
  {
    name: "Bit Manipulation",
    description: "Use bitwise XOR, AND, OR, and shifts to solve problems about single numbers, subsets, or power-of-two checks in O(1) or O(n) with no extra space.",
    codeTemplate: `def single_number(nums):
    result = 0
    for num in nums:
        result ^= num       # XOR cancels duplicates
    return result

def count_bits(n):
    return bin(n).count('1')

def is_power_of_two(n):
    return n > 0 and (n & (n - 1)) == 0

def get_bit(n, i):   return (n >> i) & 1
def set_bit(n, i):   return n | (1 << i)
def clear_bit(n, i): return n & ~(1 << i)`
  },
  {
    name: "DP Memo",
    description: "Solve overlapping subproblems top-down by caching recursive call results with @lru_cache or a dictionary. Write the recursive solution first, then add memoization.",
    codeTemplate: `from functools import lru_cache

def solve(n):
    @lru_cache(maxsize=None)
    def dp(state):
        if state == base:
            return base_value
        # explore subproblems
        return min(dp(state - 1) + cost, dp(next_state) + cost2)
    return dp(initial_state)

# Alternative with explicit memo dict
def dp_memo(n, memo={}):
    if n in memo: return memo[n]
    if n <= 1:    return n
    memo[n] = dp_memo(n-1, memo) + dp_memo(n-2, memo)
    return memo[n]`
  },
  {
    name: "DP Tabulation",
    description: "Build a DP table bottom-up, filling smaller subproblems first and using them to compute larger ones. Avoids recursion overhead and is often more cache-friendly than memoization.",
    codeTemplate: `def dp_tabulation(n):
    dp = [0] * (n + 1)
    # base cases
    dp[0] = 0
    dp[1] = 1
    for i in range(2, n + 1):
        dp[i] = dp[i - 1] + dp[i - 2]   # transition
    return dp[n]

def knapsack_01(weights, values, capacity):
    n = len(weights)
    dp = [[0] * (capacity + 1) for _ in range(n + 1)]
    for i in range(1, n + 1):
        for w in range(capacity + 1):
            dp[i][w] = dp[i-1][w]
            if weights[i-1] <= w:
                dp[i][w] = max(dp[i][w], dp[i-1][w-weights[i-1]] + values[i-1])
    return dp[n][capacity]`
  },
  {
    name: "DP Subsequences",
    description: "DP where dp[i] represents the best answer for the subarray/subsequence ending or starting at index i. Used for longest increasing subsequence, best time to buy/sell, and similar problems.",
    codeTemplate: `def lis(nums):
    if not nums:
        return 0
    n = len(nums)
    dp = [1] * n
    for i in range(1, n):
        for j in range(i):
            if nums[j] < nums[i]:
                dp[i] = max(dp[i], dp[j] + 1)
    return max(dp)

def max_profit(prices):
    min_price = float('inf')
    max_gain  = 0
    for price in prices:
        min_price = min(min_price, price)
        max_gain  = max(max_gain, price - min_price)
    return max_gain`
  },
  {
    name: "DP Grid",
    description: "Fill a 2D DP table where dp[i][j] depends on neighboring cells. Common for path counting, minimum path sum, and obstacle grid problems solved in O(m*n).",
    codeTemplate: `def min_path_sum(grid):
    rows, cols = len(grid), len(grid[0])
    dp = [[0] * cols for _ in range(rows)]
    dp[0][0] = grid[0][0]
    for j in range(1, cols):
        dp[0][j] = dp[0][j-1] + grid[0][j]
    for i in range(1, rows):
        dp[i][0] = dp[i-1][0] + grid[i][0]
    for i in range(1, rows):
        for j in range(1, cols):
            dp[i][j] = grid[i][j] + min(dp[i-1][j], dp[i][j-1])
    return dp[rows-1][cols-1]`
  },
  {
    name: "DP Strings",
    description: "2D DP where dp[i][j] represents the answer for the first i characters of s1 and first j characters of s2. Covers edit distance, LCS, interleaving strings, and wildcard matching.",
    codeTemplate: `def edit_distance(s1, s2):
    m, n = len(s1), len(s2)
    dp = [[0] * (n + 1) for _ in range(m + 1)]
    for i in range(m + 1): dp[i][0] = i
    for j in range(n + 1): dp[0][j] = j
    for i in range(1, m + 1):
        for j in range(1, n + 1):
            if s1[i-1] == s2[j-1]:
                dp[i][j] = dp[i-1][j-1]
            else:
                dp[i][j] = 1 + min(dp[i-1][j], dp[i][j-1], dp[i-1][j-1])
    return dp[m][n]`
  },
  {
    name: "Heap Top-K",
    description: "Use a min-heap of size K to find the K largest elements in O(n log k), or a max-heap to find the K smallest. Python's heapq is a min-heap; negate values for max-heap behavior.",
    codeTemplate: `import heapq

def top_k_largest(nums, k):
    min_heap = []
    for num in nums:
        heapq.heappush(min_heap, num)
        if len(min_heap) > k:
            heapq.heappop(min_heap)   # evict smallest
    return list(min_heap)

def k_closest(points, k):
    # max-heap trick: store (-dist, point)
    heap = []
    for x, y in points:
        dist = x*x + y*y
        heapq.heappush(heap, (-dist, (x, y)))
        if len(heap) > k:
            heapq.heappop(heap)
    return [p for _, p in heap]`
  },
  {
    name: "Quick Select",
    description: "Partition-based selection that finds the kth smallest element in O(n) average time without fully sorting the array. Leverages the same partitioning logic as quicksort.",
    codeTemplate: `import random

def quickselect(arr, k):
    # returns kth smallest (1-indexed)
    def partition(lo, hi):
        pivot_idx = random.randint(lo, hi)
        arr[pivot_idx], arr[hi] = arr[hi], arr[pivot_idx]
        pivot = arr[hi]
        i = lo
        for j in range(lo, hi):
            if arr[j] <= pivot:
                arr[i], arr[j] = arr[j], arr[i]
                i += 1
        arr[i], arr[hi] = arr[hi], arr[i]
        return i

    lo, hi = 0, len(arr) - 1
    while lo <= hi:
        p = partition(lo, hi)
        if p == k - 1:   return arr[p]
        elif p < k - 1:  lo = p + 1
        else:            hi = p - 1`
  }
]

// === CORE COMPONENTS (CodeBlock, FilterBar, QuickLogFAB, ProblemRow, ProblemTable) ===
// ============================================================
// 04_core_components.js
// CodeBlock | FilterBar | QuickLogFAB | ProblemRow | ProblemTable
// NO imports, NO exports — globals from foundation + assembled file
// ============================================================

// ─────────────────────────────────────────────
// Component 1: CodeBlock
// ─────────────────────────────────────────────
function CodeBlock({ code, maxHeight = '300px' }) {
  const [copied, setCopied] = useState(false);

  function highlight(raw) {
    // Escape HTML entities first so injected HTML is safe
    let escaped = raw
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');

    // Use placeholder tokens so later passes don't re-process already-highlighted spans
    const tokens = [];
    function placeholder(html) {
      const key = `\x00TOKEN${tokens.length}\x00`;
      tokens.push(html);
      return key;
    }

    // 1. Comments — #... to end of line
    escaped = escaped.replace(/(#[^\n]*)/g, (m) =>
      placeholder(`<span style="color:${T.muted}">${m}</span>`)
    );

    // 2. Strings — double-quoted and single-quoted (non-greedy, same-line)
    escaped = escaped.replace(/("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')/g, (m) =>
      placeholder(`<span style="color:${T.green}">${m}</span>`)
    );

    // 3. Keywords
    const keywords = [
      'def','for','while','if','else','elif','return','import','from','class',
      'in','not','and','or','True','False','None','try','except','with','as',
      'yield','lambda','pass','break','continue','raise'
    ];
    const kwRe = new RegExp(`\\b(${keywords.join('|')})\\b`, 'g');
    escaped = escaped.replace(kwRe, (m) =>
      placeholder(`<span style="color:${T.pink}">${m}</span>`)
    );

    // 4. Builtins
    const builtins = [
      'print','len','range','int','str','list','dict','set','tuple','sorted',
      'map','filter','zip','enumerate','max','min','sum','abs','any','all'
    ];
    const builtinRe = new RegExp(`\\b(${builtins.join('|')})\\b`, 'g');
    escaped = escaped.replace(builtinRe, (m) =>
      placeholder(`<span style="color:${T.blue}">${m}</span>`)
    );

    // 5. Numbers (integers and floats, not inside words)
    escaped = escaped.replace(/\b(\d+\.?\d*)\b/g, (m) =>
      placeholder(`<span style="color:${T.purple}">${m}</span>`)
    );

    // Restore all tokens
    tokens.forEach((html, i) => {
      escaped = escaped.replace(`\x00TOKEN${i}\x00`, html);
    });

    return escaped;
  }

  function handleCopy() {
    navigator.clipboard.writeText(code).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  }

  return (
    <div style={{ position: 'relative' }}>
      <button
        onClick={handleCopy}
        title="Copy code"
        style={{
          position: 'absolute',
          top: 8,
          right: 8,
          background: T.elevated,
          color: copied ? T.green : T.muted,
          border: `1px solid ${T.muted}`,
          borderRadius: 4,
          padding: '2px 8px',
          cursor: 'pointer',
          fontSize: 12,
          fontFamily: FONT,
          zIndex: 1,
          display: 'flex',
          alignItems: 'center',
          gap: 4,
        }}
      >
        <Copy size={12} />
        {copied ? 'Copied!' : 'Copy'}
      </button>
      <pre
        style={{
          background: T.bg,
          color: T.text,
          fontFamily: FONT,
          fontSize: 13,
          lineHeight: 1.6,
          padding: '16px 48px 16px 16px',
          borderRadius: 8,
          overflowX: 'auto',
          overflowY: 'auto',
          maxHeight: maxHeight,
          margin: 0,
          whiteSpace: 'pre',
        }}
      >
        <code
          dangerouslySetInnerHTML={{ __html: highlight(code || '') }}
        />
      </pre>
    </div>
  );
}

// ─────────────────────────────────────────────
// Component 2: FilterBar
// ─────────────────────────────────────────────
function FilterBar({ filters, setFilters, patternNames }) {
  const inputStyle = {
    background: T.elevated,
    color: T.text,
    border: `1px solid ${T.muted}`,
    borderRadius: 6,
    padding: '6px 10px',
    fontSize: 13,
    outline: 'none',
  };

  function update(key, value) {
    setFilters(prev => ({ ...prev, [key]: value }));
  }

  return (
    <div className="flex flex-wrap gap-2 p-2">
      {/* Search */}
      <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }} className="flex-1">
        <Search
          size={14}
          style={{
            position: 'absolute',
            left: 8,
            color: T.muted,
            pointerEvents: 'none',
          }}
        />
        <input
          autoFocus
          type="text"
          placeholder="Search problems…"
          value={filters.search}
          onChange={e => update('search', e.target.value)}
          style={{
            ...inputStyle,
            paddingLeft: 28,
            minWidth: 180,
            width: '100%',
          }}
        />
      </div>

      {/* Category */}
      <select
        value={filters.category}
        onChange={e => update('category', e.target.value)}
        style={inputStyle}
      >
        <option value="All">All Categories</option>
        {CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
      </select>

      {/* Difficulty */}
      <select
        value={filters.difficulty}
        onChange={e => update('difficulty', e.target.value)}
        style={inputStyle}
      >
        <option value="All">All Difficulties</option>
        {DIFFICULTIES.map(d => <option key={d} value={d}>{d}</option>)}
      </select>

      {/* Status */}
      <select
        value={filters.status}
        onChange={e => update('status', e.target.value)}
        style={inputStyle}
      >
        <option value="All">All Statuses</option>
        {STATUSES.map(s => <option key={s} value={s}>{s}</option>)}
      </select>

      {/* Pattern */}
      <select
        value={filters.pattern}
        onChange={e => update('pattern', e.target.value)}
        style={inputStyle}
      >
        <option value="All">All Patterns</option>
        {(patternNames || []).map(p => <option key={p} value={p}>{p}</option>)}
      </select>

      {/* Due */}
      <select
        value={filters.due}
        onChange={e => update('due', e.target.value)}
        style={inputStyle}
      >
        <option value="All">Any Due Date</option>
        <option value="Due Today">Due Today</option>
        <option value="Overdue">Overdue</option>
      </select>
    </div>
  );
}

// ─────────────────────────────────────────────
// Component 3: QuickLogFAB
// ─────────────────────────────────────────────
function QuickLogFAB({ problems, dispatch }) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState(null);
  const [status, setStatus] = useState('Solved');
  const [confidence, setConfidence] = useState(3);
  const [keyInsight, setKeyInsight] = useState('');
  const searchRef = useRef(null);

  // Auto-focus search when modal opens
  useEffect(() => {
    if (open && !selected && searchRef.current) {
      setTimeout(() => searchRef.current && searchRef.current.focus(), 50);
    }
  }, [open, selected]);

  // Escape key closes
  useEffect(() => {
    function onKey(e) {
      if (e.key === 'Escape') handleClose();
    }
    if (open) window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  function handleClose() {
    setOpen(false);
    setSearch('');
    setSelected(null);
    setStatus('Solved');
    setConfidence(3);
    setKeyInsight('');
  }

  function handleSave() {
    if (!selected) return;
    const changes = { status, confidence };
    if (keyInsight.trim()) changes.keyInsight = keyInsight.trim();
    dispatch({ type: ACTIONS.UPDATE_PROBLEM, payload: { id: selected.id, changes } });
    handleClose();
  }

  // Filter problems for step 1
  const filtered = useMemo(() => {
    if (!search.trim()) return [];
    const q = search.toLowerCase();
    return (problems || [])
      .filter(p =>
        p.name.toLowerCase().includes(q) ||
        String(p.lcNumber).includes(q)
      )
      .slice(0, 5);
  }, [search, problems]);

  const inputStyle = {
    background: T.elevated,
    color: T.text,
    border: `1px solid ${T.muted}`,
    borderRadius: 6,
    padding: '8px 10px',
    fontSize: 13,
    outline: 'none',
    width: '100%',
    boxSizing: 'border-box',
  };

  return (
    <>
      {/* FAB Button */}
      <button
        onClick={() => setOpen(true)}
        title="Quick Log (15s)"
        style={{
          position: 'fixed',
          bottom: 24,
          right: 24,
          zIndex: 50,
          width: 56,
          height: 56,
          borderRadius: '50%',
          background: T.orange,
          color: '#fff',
          border: 'none',
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          boxShadow: '0 4px 16px rgba(0,0,0,0.4)',
          transition: 'transform 0.15s',
        }}
        onMouseEnter={e => e.currentTarget.style.transform = 'scale(1.1)'}
        onMouseLeave={e => e.currentTarget.style.transform = 'scale(1)'}
      >
        <Plus size={24} />
      </button>

      {/* Modal */}
      {open && (
        <div
          onClick={handleClose}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.6)',
            zIndex: 50,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <div
            onClick={e => e.stopPropagation()}
            style={{
              background: T.surface,
              borderRadius: 12,
              padding: 24,
              width: '100%',
              maxWidth: 480,
              margin: 16,
              boxShadow: '0 8px 32px rgba(0,0,0,0.5)',
            }}
          >
            {/* Header */}
            <div className="flex items-center justify-between mb-4">
              <h3 style={{ color: T.text, margin: 0, fontFamily: FONT, fontSize: 16, fontWeight: 600 }}>
                Quick Log
              </h3>
              <button
                onClick={handleClose}
                style={{ background: 'none', border: 'none', color: T.muted, cursor: 'pointer', padding: 4 }}
              >
                <X size={18} />
              </button>
            </div>

            {/* Step 1: Search */}
            {!selected && (
              <div>
                <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                  <Search size={14} style={{ position: 'absolute', left: 10, color: T.muted, pointerEvents: 'none' }} />
                  <input
                    ref={searchRef}
                    type="text"
                    placeholder="Search by name or LC#…"
                    value={search}
                    onChange={e => setSearch(e.target.value)}
                    style={{ ...inputStyle, paddingLeft: 32 }}
                  />
                </div>
                {search.trim() && filtered.length === 0 && (
                  <p style={{ color: T.muted, fontSize: 13, marginTop: 8 }}>No problems found.</p>
                )}
                {filtered.length > 0 && (
                  <div style={{ marginTop: 8, borderRadius: 6, overflow: 'hidden', border: `1px solid ${T.muted}` }}>
                    {filtered.map((p, i) => (
                      <div
                        key={p.id}
                        onClick={() => { setSelected(p); setStatus(p.status !== 'Not Started' ? p.status : 'Solved'); setConfidence(p.confidence || 3); }}
                        style={{
                          padding: '10px 12px',
                          cursor: 'pointer',
                          background: T.elevated,
                          borderBottom: i < filtered.length - 1 ? `1px solid ${T.muted}` : 'none',
                          display: 'flex',
                          alignItems: 'center',
                          gap: 10,
                          transition: 'background 0.1s',
                        }}
                        onMouseEnter={e => e.currentTarget.style.background = T.bg}
                        onMouseLeave={e => e.currentTarget.style.background = T.elevated}
                      >
                        <span style={{ color: T.muted, fontSize: 12, minWidth: 32 }}>{p.lcNumber}</span>
                        <span style={{ color: T.text, fontSize: 13, flex: 1 }}>{p.name}</span>
                        <span style={{
                          color: DIFF_COLOR[p.difficulty],
                          fontSize: 11,
                          background: DIFF_COLOR[p.difficulty] + '22',
                          borderRadius: 4,
                          padding: '1px 6px',
                        }}>{p.difficulty}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Step 2: Log */}
            {selected && (
              <div>
                {/* Selected problem header */}
                <div
                  className="flex items-center gap-2 mb-4 p-2 rounded"
                  style={{ background: T.elevated }}
                >
                  <span style={{ color: T.muted, fontSize: 12 }}>{selected.lcNumber}</span>
                  <span style={{ color: T.text, fontSize: 14, fontWeight: 500, flex: 1 }}>{selected.name}</span>
                  <button
                    onClick={() => { setSelected(null); setSearch(''); }}
                    style={{ background: 'none', border: 'none', color: T.muted, cursor: 'pointer', padding: 2 }}
                  >
                    <X size={14} />
                  </button>
                </div>

                {/* Status buttons */}
                <div className="mb-3">
                  <p style={{ color: T.muted, fontSize: 12, marginBottom: 6 }}>Status</p>
                  <div className="flex gap-2 flex-wrap">
                    {STATUSES.map(s => (
                      <button
                        key={s}
                        onClick={() => setStatus(s)}
                        style={{
                          padding: '5px 12px',
                          borderRadius: 6,
                          fontSize: 12,
                          cursor: 'pointer',
                          border: `1px solid ${status === s ? T.orange : T.muted}`,
                          background: status === s ? T.orange + '33' : T.bg,
                          color: status === s ? T.orange : T.muted,
                          fontFamily: FONT,
                          transition: 'all 0.15s',
                        }}
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Confidence dots */}
                <div className="mb-3">
                  <p style={{ color: T.muted, fontSize: 12, marginBottom: 6 }}>Confidence</p>
                  <div className="flex gap-2 items-center">
                    {[1, 2, 3, 4, 5].map(n => (
                      <button
                        key={n}
                        onClick={() => setConfidence(n)}
                        title={`Confidence ${n}`}
                        style={{
                          width: 20,
                          height: 20,
                          borderRadius: '50%',
                          border: 'none',
                          cursor: 'pointer',
                          background: n <= confidence ? T.purple : T.elevated,
                          transition: 'background 0.15s',
                          padding: 0,
                        }}
                      />
                    ))}
                    <span style={{ color: T.muted, fontSize: 12, marginLeft: 6 }}>{confidence}/5</span>
                  </div>
                </div>

                {/* Key Insight */}
                <div className="mb-4">
                  <p style={{ color: T.muted, fontSize: 12, marginBottom: 6 }}>Key Insight <span style={{ color: T.muted, fontStyle: 'italic' }}>(optional)</span></p>
                  <input
                    type="text"
                    value={keyInsight}
                    onChange={e => setKeyInsight(e.target.value)}
                    placeholder="One-liner trick…"
                    style={inputStyle}
                    onKeyDown={e => { if (e.key === 'Enter') handleSave(); }}
                  />
                </div>

                {/* Save */}
                <button
                  onClick={handleSave}
                  style={{
                    width: '100%',
                    padding: '10px 0',
                    background: T.green,
                    color: T.bg,
                    border: 'none',
                    borderRadius: 8,
                    fontFamily: FONT,
                    fontSize: 14,
                    fontWeight: 700,
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 6,
                    transition: 'opacity 0.15s',
                  }}
                  onMouseEnter={e => e.currentTarget.style.opacity = '0.85'}
                  onMouseLeave={e => e.currentTarget.style.opacity = '1'}
                >
                  <Check size={16} /> Save
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}

// ─────────────────────────────────────────────
// Component 4: ProblemRow
// ─────────────────────────────────────────────
function ProblemRow({ problem, onSelect, dispatch }) {
  const [hovered, setHovered] = useState(false);

  function formatRelativeDate(dateStr) {
    if (!dateStr) return '—';
    const now = new Date();
    const d = new Date(dateStr);
    // Strip time for day comparison
    const todayMid = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const targetMid = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    const diffDays = Math.round((targetMid - todayMid) / 86400000);
    if (diffDays === 0) return 'Today';
    if (diffDays === 1) return 'Tomorrow';
    if (diffDays === -1) return '1d ago';
    if (diffDays < 0) return `${Math.abs(diffDays)}d ago`;
    return `in ${diffDays}d`;
  }

  function getDueColor(dateStr) {
    if (!dateStr) return T.muted;
    const now = new Date();
    const todayMid = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const d = new Date(dateStr);
    const targetMid = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    const diffDays = Math.round((targetMid - todayMid) / 86400000);
    if (diffDays < 0) return T.pink;
    if (diffDays === 0) return T.blue;
    return T.muted;
  }

  function cycleStatus(e) {
    e.stopPropagation();
    const idx = STATUSES.indexOf(problem.status);
    const nextStatus = STATUSES[(idx + 1) % STATUSES.length];
    dispatch({ type: ACTIONS.UPDATE_PROBLEM, payload: { id: problem.id, changes: { status: nextStatus } } });
  }

  function StatusIcon() {
    const s = problem.status;
    if (s === 'Solved') return <Check size={15} style={{ color: T.green }} />;
    if (s === 'Revisit') return <RotateCcw size={15} style={{ color: T.blue }} />;
    if (s === 'Attempted') return (
      <div style={{
        width: 15, height: 15, borderRadius: '50%',
        border: `2px solid ${T.yellow}`,
        background: `linear-gradient(to right, ${T.yellow} 50%, transparent 50%)`,
      }} />
    );
    // Not Started
    return <div style={{ width: 15, height: 15, borderRadius: '50%', border: `2px solid ${T.muted}` }} />;
  }

  const cellStyle = {
    padding: '8px 6px',
    verticalAlign: 'middle',
    fontSize: 13,
  };

  return (
    <tr
      onClick={() => onSelect(problem.id)}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        cursor: 'pointer',
        background: hovered ? T.elevated : 'transparent',
        transition: 'background 0.1s',
      }}
    >
      {/* LC# */}
      <td style={{ ...cellStyle, color: T.muted, minWidth: 42 }}>{problem.lcNumber}</td>

      {/* Name */}
      <td style={{ ...cellStyle, maxWidth: 220 }}>
        <div style={{
          color: T.text,
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
          maxWidth: 220,
        }}>
          {problem.name}
        </div>
      </td>

      {/* Category */}
      <td style={cellStyle}>
        <span style={{
          background: T.orange + '22',
          color: T.orange,
          borderRadius: 4,
          padding: '2px 6px',
          fontSize: 11,
          whiteSpace: 'nowrap',
        }}>
          {problem.category}
        </span>
      </td>

      {/* Difficulty */}
      <td style={cellStyle}>
        <span style={{
          background: (DIFF_COLOR[problem.difficulty] || T.muted) + '22',
          color: DIFF_COLOR[problem.difficulty] || T.muted,
          borderRadius: 4,
          padding: '2px 6px',
          fontSize: 11,
        }}>
          {problem.difficulty}
        </span>
      </td>

      {/* Status (cycle on click) */}
      <td style={{ ...cellStyle, textAlign: 'center' }}>
        <button
          onClick={cycleStatus}
          title={`Status: ${problem.status} — click to cycle`}
          style={{
            background: 'none',
            border: 'none',
            cursor: 'pointer',
            padding: 2,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <StatusIcon />
        </button>
      </td>

      {/* Confidence dots */}
      <td style={{ ...cellStyle, textAlign: 'center' }}>
        <div className="flex gap-1 items-center justify-center">
          {[1, 2, 3, 4, 5].map(n => (
            <div
              key={n}
              style={{
                width: 8,
                height: 8,
                borderRadius: '50%',
                background: n <= (problem.confidence || 0) ? T.purple : T.elevated,
              }}
            />
          ))}
        </div>
      </td>

      {/* Patterns */}
      <td style={cellStyle}>
        <div className="flex flex-wrap gap-1">
          {(problem.patternTags || []).slice(0, 2).map(tag => (
            <span
              key={tag}
              style={{
                fontSize: 10,
                border: `1px solid ${T.orange}`,
                color: T.orange,
                borderRadius: 3,
                padding: '1px 4px',
                whiteSpace: 'nowrap',
              }}
            >
              {tag}
            </span>
          ))}
          {(problem.patternTags || []).length > 2 && (
            <span style={{ fontSize: 10, color: T.muted }}>
              +{problem.patternTags.length - 2}
            </span>
          )}
        </div>
      </td>

      {/* Due */}
      <td style={{ ...cellStyle, color: getDueColor(problem.nextRevisionDate), whiteSpace: 'nowrap' }}>
        {formatRelativeDate(problem.nextRevisionDate)}
      </td>

      {/* Link */}
      <td style={{ ...cellStyle, textAlign: 'center' }}>
        {problem.url && (
          <a
            href={problem.url}
            target="_blank"
            rel="noopener noreferrer"
            onClick={e => e.stopPropagation()}
            title="Open on LeetCode"
            style={{ color: T.muted, display: 'inline-flex', alignItems: 'center' }}
          >
            <ExternalLink size={14} />
          </a>
        )}
      </td>
    </tr>
  );
}

// ─────────────────────────────────────────────
// Component 5: ProblemTable
// ─────────────────────────────────────────────
function ProblemTable({ problems, patterns, dispatch, onSelectProblem }) {
  const [filters, setFilters] = useState({
    search: '',
    category: 'All',
    difficulty: 'All',
    status: 'All',
    pattern: 'All',
    due: 'All',
  });
  const [sortBy, setSortBy] = useState('lcNumber');
  const [sortDir, setSortDir] = useState('asc');
  const [showAddForm, setShowAddForm] = useState(false);

  // Add-form state
  const [addForm, setAddForm] = useState({
    lcNumber: '',
    name: '',
    url: '',
    category: CATEGORIES[0],
    difficulty: 'Medium',
    patternTags: [],
  });

  const patternNames = useMemo(
    () => (patterns || []).map(p => p.name),
    [patterns]
  );

  // Filtering
  const filteredProblems = useMemo(() => {
    const today = new Date();
    const todayMid = new Date(today.getFullYear(), today.getMonth(), today.getDate());

    return (problems || []).filter(p => {
      // Search
      if (filters.search) {
        const q = filters.search.toLowerCase();
        const matchesSearch =
          p.name.toLowerCase().includes(q) ||
          String(p.lcNumber).includes(q) ||
          (p.notes || '').toLowerCase().includes(q);
        if (!matchesSearch) return false;
      }

      if (filters.category !== 'All' && p.category !== filters.category) return false;
      if (filters.difficulty !== 'All' && p.difficulty !== filters.difficulty) return false;
      if (filters.status !== 'All' && p.status !== filters.status) return false;

      if (filters.pattern !== 'All') {
        if (!(p.patternTags || []).includes(filters.pattern)) return false;
      }

      if (filters.due !== 'All') {
        if (!p.nextRevisionDate) return false;
        const d = new Date(p.nextRevisionDate);
        const targetMid = new Date(d.getFullYear(), d.getMonth(), d.getDate());
        const diffDays = Math.round((targetMid - todayMid) / 86400000);
        if (filters.due === 'Due Today' && diffDays !== 0) return false;
        if (filters.due === 'Overdue' && diffDays >= 0) return false;
      }

      return true;
    });
  }, [problems, filters]);

  // Sorting
  const sortedProblems = useMemo(() => {
    const arr = [...filteredProblems];
    arr.sort((a, b) => {
      let aVal, bVal;
      switch (sortBy) {
        case 'lcNumber':   aVal = Number(a.lcNumber) || 0; bVal = Number(b.lcNumber) || 0; break;
        case 'name':       aVal = a.name.toLowerCase(); bVal = b.name.toLowerCase(); break;
        case 'difficulty': aVal = ['Easy','Medium','Hard'].indexOf(a.difficulty); bVal = ['Easy','Medium','Hard'].indexOf(b.difficulty); break;
        case 'status':     aVal = STATUSES.indexOf(a.status); bVal = STATUSES.indexOf(b.status); break;
        case 'confidence': aVal = a.confidence || 0; bVal = b.confidence || 0; break;
        case 'due':        aVal = a.nextRevisionDate || 'zzz'; bVal = b.nextRevisionDate || 'zzz'; break;
        default:           aVal = 0; bVal = 0;
      }
      if (aVal < bVal) return sortDir === 'asc' ? -1 : 1;
      if (aVal > bVal) return sortDir === 'asc' ? 1 : -1;
      return 0;
    });
    return arr;
  }, [filteredProblems, sortBy, sortDir]);

  function handleSort(col) {
    if (sortBy === col) {
      setSortDir(d => d === 'asc' ? 'desc' : 'asc');
    } else {
      setSortBy(col);
      setSortDir('asc');
    }
  }

  function togglePatternTag(name) {
    setAddForm(prev => ({
      ...prev,
      patternTags: prev.patternTags.includes(name)
        ? prev.patternTags.filter(t => t !== name)
        : [...prev.patternTags, name],
    }));
  }

  function handleAddSave() {
    if (!addForm.name.trim()) return;
    const newProblem = {
      id: crypto.randomUUID(),
      lcNumber: Number(addForm.lcNumber) || 0,
      name: addForm.name.trim(),
      url: addForm.url.trim(),
      category: addForm.category,
      difficulty: addForm.difficulty,
      patternTags: addForm.patternTags,
      status: 'Not Started',
      confidence: 0,
      keyInsight: '',
      notes: '',
      complexity: { time: '', space: '' },
      edgeCases: '',
      revisionHistory: [],
      lastSolvedDate: null,
      nextRevisionDate: null,
      createdAt: new Date().toISOString(),
      isCustom: true,
    };
    dispatch({ type: ACTIONS.ADD_PROBLEM, payload: newProblem });
    setShowAddForm(false);
    setAddForm({
      lcNumber: '',
      name: '',
      url: '',
      category: CATEGORIES[0],
      difficulty: 'Medium',
      patternTags: [],
    });
  }

  const thStyle = {
    padding: '8px 6px',
    color: T.muted,
    fontSize: 12,
    textAlign: 'left',
    background: T.surface,
    userSelect: 'none',
    whiteSpace: 'nowrap',
    position: 'sticky',
    top: 0,
    zIndex: 1,
  };

  const columns = [
    { key: 'lcNumber',   label: '#',          sortable: true  },
    { key: 'name',       label: 'Name',        sortable: true  },
    { key: 'category',   label: 'Category',    sortable: false },
    { key: 'difficulty', label: 'Difficulty',  sortable: true  },
    { key: 'status',     label: 'Status',      sortable: true  },
    { key: 'confidence', label: 'Confidence',  sortable: true  },
    { key: 'patterns',   label: 'Patterns',    sortable: false },
    { key: 'due',        label: 'Due',         sortable: true  },
    { key: 'link',       label: '',            sortable: false },
  ];

  const inputStyle = {
    background: T.elevated,
    color: T.text,
    border: `1px solid ${T.muted}`,
    borderRadius: 6,
    padding: '6px 10px',
    fontSize: 13,
    outline: 'none',
    width: '100%',
    boxSizing: 'border-box',
  };

  return (
    <div style={{ background: T.surface, borderRadius: 10, overflow: 'hidden' }}>
      {/* FilterBar + Add button */}
      <div className="flex items-start gap-2 p-3" style={{ borderBottom: `1px solid ${T.elevated}` }}>
        <div style={{ flex: 1 }}>
          <FilterBar filters={filters} setFilters={setFilters} patternNames={patternNames} />
        </div>
        <button
          onClick={() => setShowAddForm(v => !v)}
          title="Add Problem"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            padding: '7px 14px',
            background: T.blue + '22',
            color: T.blue,
            border: `1px solid ${T.blue}`,
            borderRadius: 6,
            fontSize: 13,
            cursor: 'pointer',
            fontFamily: FONT,
            whiteSpace: 'nowrap',
            marginTop: 2,
          }}
        >
          <Plus size={14} /> Add Problem
        </button>
      </div>

      {/* Add Problem Form */}
      {showAddForm && (
        <div style={{ padding: 16, background: T.bg, borderBottom: `1px solid ${T.elevated}` }}>
          <h4 style={{ color: T.text, margin: '0 0 12px', fontFamily: FONT, fontSize: 14 }}>Add New Problem</h4>
          <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))' }}>
            <div>
              <label style={{ color: T.muted, fontSize: 11 }}>LC #</label>
              <input
                type="number"
                value={addForm.lcNumber}
                onChange={e => setAddForm(p => ({ ...p, lcNumber: e.target.value }))}
                placeholder="1234"
                style={inputStyle}
              />
            </div>
            <div>
              <label style={{ color: T.muted, fontSize: 11 }}>Name *</label>
              <input
                type="text"
                value={addForm.name}
                onChange={e => setAddForm(p => ({ ...p, name: e.target.value }))}
                placeholder="Two Sum"
                style={inputStyle}
              />
            </div>
            <div>
              <label style={{ color: T.muted, fontSize: 11 }}>URL</label>
              <input
                type="url"
                value={addForm.url}
                onChange={e => setAddForm(p => ({ ...p, url: e.target.value }))}
                placeholder="https://leetcode.com/problems/..."
                style={inputStyle}
              />
            </div>
            <div>
              <label style={{ color: T.muted, fontSize: 11 }}>Category</label>
              <select
                value={addForm.category}
                onChange={e => setAddForm(p => ({ ...p, category: e.target.value }))}
                style={inputStyle}
              >
                {CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div>
              <label style={{ color: T.muted, fontSize: 11 }}>Difficulty</label>
              <select
                value={addForm.difficulty}
                onChange={e => setAddForm(p => ({ ...p, difficulty: e.target.value }))}
                style={inputStyle}
              >
                {DIFFICULTIES.map(d => <option key={d} value={d}>{d}</option>)}
              </select>
            </div>
          </div>

          {/* Pattern Tags */}
          {patternNames.length > 0 && (
            <div className="mt-3">
              <label style={{ color: T.muted, fontSize: 11, display: 'block', marginBottom: 6 }}>Pattern Tags</label>
              <div className="flex flex-wrap gap-1">
                {patternNames.map(name => {
                  const active = addForm.patternTags.includes(name);
                  return (
                    <button
                      key={name}
                      onClick={() => togglePatternTag(name)}
                      style={{
                        fontSize: 11,
                        padding: '2px 8px',
                        borderRadius: 4,
                        border: `1px solid ${active ? T.orange : T.muted}`,
                        background: active ? T.orange + '33' : T.elevated,
                        color: active ? T.orange : T.muted,
                        cursor: 'pointer',
                        fontFamily: FONT,
                      }}
                    >
                      {name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="flex gap-2 mt-4">
            <button
              onClick={handleAddSave}
              style={{
                padding: '7px 20px',
                background: T.green,
                color: T.bg,
                border: 'none',
                borderRadius: 6,
                fontFamily: FONT,
                fontSize: 13,
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              Save
            </button>
            <button
              onClick={() => setShowAddForm(false)}
              style={{
                padding: '7px 16px',
                background: T.elevated,
                color: T.muted,
                border: `1px solid ${T.muted}`,
                borderRadius: 6,
                fontFamily: FONT,
                fontSize: 13,
                cursor: 'pointer',
              }}
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Table */}
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 720 }}>
          <thead>
            <tr>
              {columns.map(col => (
                <th
                  key={col.key}
                  style={{
                    ...thStyle,
                    cursor: col.sortable ? 'pointer' : 'default',
                  }}
                  onClick={col.sortable ? () => handleSort(col.key) : undefined}
                >
                  <div className="flex items-center gap-1">
                    {col.label}
                    {col.sortable && (
                      <ArrowUpDown
                        size={11}
                        style={{ color: sortBy === col.key ? T.orange : T.muted }}
                      />
                    )}
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sortedProblems.length === 0 ? (
              <tr>
                <td
                  colSpan={columns.length}
                  style={{ padding: 32, textAlign: 'center', color: T.muted, fontSize: 14 }}
                >
                  No problems match filters
                </td>
              </tr>
            ) : (
              sortedProblems.map(p => (
                <ProblemRow
                  key={p.id}
                  problem={p}
                  onSelect={onSelectProblem}
                  dispatch={dispatch}
                />
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Footer count */}
      <div style={{
        padding: '8px 12px',
        color: T.muted,
        fontSize: 12,
        borderTop: `1px solid ${T.elevated}`,
      }}>
        {sortedProblems.length} of {(problems || []).length} problems
      </div>
    </div>
  );
}

// === REVISION COMPONENTS (ProblemDetail, RevisionCard, TodayQueue) ===
// ============================================================
// 05_revision_components.js
// Components: ProblemDetail, RevisionCard, TodayQueue
// NO imports, NO exports — references globals from foundation
// and core components (T, DIFF_COLOR, FONT, CATEGORIES,
// STATUSES, STUMBLE_REASONS, ACTIONS, SREngine, CodeBlock)
// ============================================================

// ─────────────────────────────────────────────────────────────
// ProblemDetail — slide-out right panel
// ─────────────────────────────────────────────────────────────
function ProblemDetail({ problem, patterns, dispatch, onClose }) {
  const [deepOpen, setDeepOpen] = useState(false)
  const [localStumbles, setLocalStumbles] = useState([])
  const [keyInsightDraft, setKeyInsightDraft] = useState(problem.keyInsight || "")
  const [notesDraft, setNotesDraft] = useState(problem.notes || "")
  const [edgeCasesDraft, setEdgeCasesDraft] = useState(problem.edgeCases || "")
  const [timeDraft, setTimeDraft] = useState(problem.complexity?.time || "")
  const [spaceDraft, setSpaceDraft] = useState(problem.complexity?.space || "")

  // Local helpers
  const formatDate = (iso) => {
    if (!iso) return "—"
    const d = new Date(iso)
    return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })
  }
  const daysSince = (iso) => {
    if (!iso) return null
    const diff = Date.now() - new Date(iso).getTime()
    return Math.floor(diff / 86400000)
  }

  const handleStatusClick = (status) => {
    dispatch({ type: ACTIONS.UPDATE_PROBLEM, payload: { id: problem.id, changes: { status } } })
  }
  const handleConfidenceClick = (level) => {
    dispatch({ type: ACTIONS.UPDATE_PROBLEM, payload: { id: problem.id, changes: { confidence: level } } })
  }
  const commitKeyInsight = () => {
    dispatch({ type: ACTIONS.UPDATE_PROBLEM, payload: { id: problem.id, changes: { keyInsight: keyInsightDraft } } })
  }
  const commitNotes = () => {
    dispatch({ type: ACTIONS.UPDATE_PROBLEM, payload: { id: problem.id, changes: { notes: notesDraft } } })
  }
  const commitEdgeCases = () => {
    dispatch({ type: ACTIONS.UPDATE_PROBLEM, payload: { id: problem.id, changes: { edgeCases: edgeCasesDraft } } })
  }
  const commitComplexity = () => {
    dispatch({ type: ACTIONS.UPDATE_PROBLEM, payload: { id: problem.id, changes: { complexity: { time: timeDraft, space: spaceDraft } } } })
  }
  const toggleStumble = (reason) => {
    setLocalStumbles(prev =>
      prev.includes(reason) ? prev.filter(r => r !== reason) : [...prev, reason]
    )
  }

  const lastDaysAgo = daysSince(problem.lastSolvedDate)

  const panelStyle = {
    position: "fixed",
    right: 0,
    top: 0,
    height: "100vh",
    width: "clamp(320px, 40%, 100%)",
    zIndex: 40,
    background: T.surface,
    overflowY: "auto",
    boxShadow: "-4px 0 24px rgba(0,0,0,0.5)",
    transition: "transform 150ms ease",
  }
  const backdropStyle = {
    position: "fixed",
    inset: 0,
    background: "rgba(0,0,0,0.4)",
    zIndex: 39,
  }
  const pillBase = {
    display: "inline-block",
    padding: "2px 10px",
    borderRadius: "9999px",
    fontSize: "0.75rem",
    fontWeight: 600,
  }
  const inputStyle = {
    width: "100%",
    background: T.elevated,
    color: T.text,
    border: `1px solid ${T.muted}`,
    borderRadius: "6px",
    padding: "8px 10px",
    fontSize: "0.875rem",
    outline: "none",
    fontFamily: "inherit",
  }
  const textareaStyle = {
    ...inputStyle,
    resize: "vertical",
    minHeight: "72px",
  }

  return (
    <>
      {/* Backdrop */}
      <div style={backdropStyle} onClick={onClose} />

      {/* Panel */}
      <div style={panelStyle}>
        <div className="p-5 flex flex-col gap-5">

          {/* ── Header ── */}
          <div className="flex flex-col gap-2">
            <div className="flex items-start justify-between gap-2">
              <div className="flex flex-col gap-1 flex-1">
                <div style={{ color: T.muted, fontSize: "0.75rem" }}>LC#{problem.lcNumber}</div>
                <div style={{ color: T.text, fontSize: "1.2rem", fontWeight: 700, lineHeight: 1.2 }}>
                  {problem.name}
                </div>
              </div>
              <button
                onClick={onClose}
                style={{ color: T.muted, background: "transparent", border: "none", cursor: "pointer", padding: "4px", borderRadius: "4px" }}
              >
                <X size={18} />
              </button>
            </div>

            {/* Difficulty + Category */}
            <div className="flex flex-wrap gap-2 items-center">
              <span style={{ ...pillBase, background: DIFF_COLOR[problem.difficulty] + "22", color: DIFF_COLOR[problem.difficulty] }}>
                {problem.difficulty}
              </span>
              <span style={{ ...pillBase, background: T.orange + "22", color: T.orange }}>
                {problem.category}
              </span>
              <a
                href={problem.url}
                target="_blank"
                rel="noopener noreferrer"
                style={{ display: "inline-flex", alignItems: "center", gap: "4px", color: T.blue, fontSize: "0.8rem", textDecoration: "none" }}
              >
                <ExternalLink size={13} /> LeetCode
              </a>
            </div>

            {/* Pattern tags */}
            {problem.patternTags && problem.patternTags.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {problem.patternTags.map(tag => (
                  <span
                    key={tag}
                    style={{ ...pillBase, background: "transparent", color: T.orange, border: `1px solid ${T.orange}` }}
                  >
                    {tag}
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* ── Quick Log ── */}
          <div className="flex flex-col gap-3" style={{ borderTop: `1px solid ${T.elevated}`, paddingTop: "16px" }}>
            <div style={{ color: T.text, fontWeight: 600, fontSize: "0.9rem" }}>Quick Log</div>

            {/* Status buttons */}
            <div>
              <div style={{ color: T.muted, fontSize: "0.75rem", marginBottom: "6px" }}>Status</div>
              <div className="flex flex-wrap gap-2">
                {STATUSES.map(s => {
                  const active = problem.status === s
                  return (
                    <button
                      key={s}
                      onClick={() => handleStatusClick(s)}
                      style={{
                        padding: "5px 12px",
                        borderRadius: "6px",
                        border: `1px solid ${active ? T.blue : T.muted}`,
                        background: active ? T.blue + "22" : "transparent",
                        color: active ? T.blue : T.muted,
                        fontSize: "0.8rem",
                        cursor: "pointer",
                        fontWeight: active ? 700 : 400,
                        transition: "all 120ms",
                      }}
                    >
                      {s}
                    </button>
                  )
                })}
              </div>
            </div>

            {/* Confidence dots */}
            <div>
              <div style={{ color: T.muted, fontSize: "0.75rem", marginBottom: "6px" }}>Confidence</div>
              <div className="flex gap-2">
                {[1, 2, 3, 4, 5].map(level => (
                  <button
                    key={level}
                    onClick={() => handleConfidenceClick(level)}
                    title={`Confidence ${level}`}
                    style={{
                      width: "22px",
                      height: "22px",
                      borderRadius: "50%",
                      border: "none",
                      cursor: "pointer",
                      background: level <= problem.confidence ? T.purple : T.elevated,
                      transition: "background 120ms",
                    }}
                  />
                ))}
              </div>
            </div>

            {/* Key Insight */}
            <div>
              <div style={{ color: T.muted, fontSize: "0.75rem", marginBottom: "6px" }}>Key Insight</div>
              <input
                type="text"
                value={keyInsightDraft}
                onChange={e => setKeyInsightDraft(e.target.value)}
                onBlur={commitKeyInsight}
                onKeyDown={e => { if (e.key === "Enter") { commitKeyInsight(); e.target.blur() } }}
                placeholder="What's the one trick to crack this?"
                style={inputStyle}
              />
            </div>
          </div>

          {/* ── Deep Notes (collapsible) ── */}
          <div style={{ borderTop: `1px solid ${T.elevated}`, paddingTop: "16px" }}>
            <button
              onClick={() => setDeepOpen(o => !o)}
              style={{
                display: "flex",
                alignItems: "center",
                gap: "6px",
                background: "transparent",
                border: "none",
                cursor: "pointer",
                color: T.text,
                fontWeight: 600,
                fontSize: "0.9rem",
                padding: 0,
                width: "100%",
                justifyContent: "space-between",
              }}
            >
              <span>Deep Notes</span>
              {deepOpen ? <ChevronUp size={16} color={T.muted} /> : <ChevronDown size={16} color={T.muted} />}
            </button>

            {deepOpen && (
              <div className="flex flex-col gap-3 mt-3">
                {/* Notes */}
                <div>
                  <div style={{ color: T.muted, fontSize: "0.75rem", marginBottom: "4px" }}>
                    Notes <span style={{ fontStyle: "italic" }}>— what's different about THIS problem?</span>
                  </div>
                  <textarea
                    value={notesDraft}
                    onChange={e => setNotesDraft(e.target.value)}
                    onBlur={commitNotes}
                    style={textareaStyle}
                  />
                </div>

                {/* Complexity */}
                <div>
                  <div style={{ color: T.muted, fontSize: "0.75rem", marginBottom: "4px" }}>Complexity</div>
                  <div className="flex gap-3">
                    <div className="flex items-center gap-2 flex-1">
                      <span style={{ color: T.muted, fontSize: "0.8rem", whiteSpace: "nowrap" }}>Time:</span>
                      <input
                        type="text"
                        value={timeDraft}
                        onChange={e => setTimeDraft(e.target.value)}
                        onBlur={commitComplexity}
                        placeholder="O(n)"
                        style={{ ...inputStyle, flex: 1 }}
                      />
                    </div>
                    <div className="flex items-center gap-2 flex-1">
                      <span style={{ color: T.muted, fontSize: "0.8rem", whiteSpace: "nowrap" }}>Space:</span>
                      <input
                        type="text"
                        value={spaceDraft}
                        onChange={e => setSpaceDraft(e.target.value)}
                        onBlur={commitComplexity}
                        placeholder="O(1)"
                        style={{ ...inputStyle, flex: 1 }}
                      />
                    </div>
                  </div>
                </div>

                {/* Edge Cases */}
                <div>
                  <div style={{ color: T.muted, fontSize: "0.75rem", marginBottom: "4px" }}>Edge Cases</div>
                  <textarea
                    value={edgeCasesDraft}
                    onChange={e => setEdgeCasesDraft(e.target.value)}
                    onBlur={commitEdgeCases}
                    placeholder="Empty input, single element, duplicates..."
                    style={textareaStyle}
                  />
                </div>

                {/* Stumbled On (only if has revision history) */}
                {problem.revisionHistory && problem.revisionHistory.length > 0 && (
                  <div>
                    <div style={{ color: T.muted, fontSize: "0.75rem", marginBottom: "6px" }}>Stumbled On</div>
                    <div className="flex flex-wrap gap-2">
                      {STUMBLE_REASONS.map(reason => {
                        const active = localStumbles.includes(reason)
                        return (
                          <button
                            key={reason}
                            onClick={() => toggleStumble(reason)}
                            style={{
                              padding: "4px 10px",
                              borderRadius: "9999px",
                              border: `1px solid ${active ? T.pink : T.muted}`,
                              background: active ? T.pink + "22" : "transparent",
                              color: active ? T.pink : T.muted,
                              fontSize: "0.75rem",
                              cursor: "pointer",
                              transition: "all 120ms",
                            }}
                          >
                            {reason}
                          </button>
                        )
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* ── Notes Prompt ── */}
          {problem.keyInsight === "" && problem.revisionHistory && problem.revisionHistory.length > 0 && (
            <div
              style={{
                background: T.blue + "15",
                border: `1px solid ${T.blue}44`,
                borderRadius: "8px",
                padding: "10px 14px",
                color: T.blue,
                fontSize: "0.8rem",
              }}
            >
              You've revised this before — add a key insight to help future recalls?
            </div>
          )}

          {/* ── Revision History ── */}
          <div style={{ borderTop: `1px solid ${T.elevated}`, paddingTop: "16px" }}>
            <div style={{ color: T.text, fontWeight: 600, fontSize: "0.9rem", marginBottom: "10px" }}>
              Revision History
            </div>
            <div style={{ color: T.muted, fontSize: "0.8rem", marginBottom: "10px" }}>
              Revised {problem.revisionHistory ? problem.revisionHistory.length : 0} time{problem.revisionHistory?.length !== 1 ? "s" : ""}
              {lastDaysAgo !== null && ` · Last: ${lastDaysAgo} day${lastDaysAgo !== 1 ? "s" : ""} ago`}
            </div>

            {!problem.revisionHistory || problem.revisionHistory.length === 0 ? (
              <div style={{ color: T.muted, fontSize: "0.8rem", fontStyle: "italic" }}>No revisions yet</div>
            ) : (
              <div className="flex flex-col gap-2">
                {[...problem.revisionHistory].reverse().map((entry, i) => (
                  <div
                    key={i}
                    style={{
                      background: T.elevated,
                      borderRadius: "6px",
                      padding: "10px 12px",
                      fontSize: "0.8rem",
                    }}
                  >
                    <div className="flex justify-between items-center mb-1">
                      <span style={{ color: T.muted }}>{formatDate(entry.date)}</span>
                      <div className="flex gap-1">
                        {[1, 2, 3, 4, 5].map(d => (
                          <span
                            key={d}
                            style={{
                              width: "10px",
                              height: "10px",
                              borderRadius: "50%",
                              display: "inline-block",
                              background: d <= (entry.confidence || 0) ? T.purple : T.surface,
                            }}
                          />
                        ))}
                      </div>
                    </div>
                    {entry.stumbledOn && entry.stumbledOn.length > 0 && (
                      <div className="flex flex-wrap gap-1 mt-1">
                        {entry.stumbledOn.map(reason => (
                          <span
                            key={reason}
                            style={{
                              background: T.pink + "22",
                              color: T.pink,
                              padding: "1px 7px",
                              borderRadius: "9999px",
                              fontSize: "0.7rem",
                            }}
                          >
                            {reason}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

        </div>
      </div>
    </>
  )
}

// ─────────────────────────────────────────────────────────────
// RevisionCard — flashcard with progressive reveal phases
// ─────────────────────────────────────────────────────────────
function RevisionCard({ problem, patterns, onComplete }) {
  const [phase, setPhase] = useState("front")
  const [selectedConfidence, setSelectedConfidence] = useState(0)
  const [selectedStumbles, setSelectedStumbles] = useState([])
  const [visible, setVisible] = useState(true)

  const transition = (nextPhase) => {
    setVisible(false)
    setTimeout(() => {
      setPhase(nextPhase)
      setVisible(true)
    }, 150)
  }

  const toggleStumble = (reason) => {
    setSelectedStumbles(prev =>
      prev.includes(reason) ? prev.filter(r => r !== reason) : [...prev, reason]
    )
  }

  const handleNext = () => {
    if (selectedConfidence > 0) {
      onComplete({ problemId: problem.id, confidence: selectedConfidence, stumbledOn: selectedStumbles })
      // Reset for next card
      setPhase("front")
      setSelectedConfidence(0)
      setSelectedStumbles([])
      setVisible(true)
    }
  }

  // Pill styles
  const pillBase = {
    display: "inline-block",
    padding: "2px 10px",
    borderRadius: "9999px",
    fontSize: "0.75rem",
    fontWeight: 600,
  }

  const cardStyle = {
    background: T.surface,
    borderRadius: "12px",
    padding: "28px",
    maxWidth: "600px",
    width: "100%",
    margin: "0 auto",
    opacity: visible ? 1 : 0,
    transition: "opacity 150ms ease",
    boxShadow: "0 4px 20px rgba(0,0,0,0.3)",
  }

  const rateBtn = {
    padding: "8px 20px",
    borderRadius: "8px",
    border: "none",
    background: T.muted + "33",
    color: T.muted,
    cursor: "pointer",
    fontSize: "0.85rem",
    transition: "all 120ms",
  }

  // Find matching pattern template
  const matchedPattern = patterns && problem.patternTags && problem.patternTags.length > 0
    ? patterns.find(p => p.name === problem.patternTags[0])
    : null

  return (
    <div style={cardStyle}>

      {/* ── Phase: front ── */}
      {phase === "front" && (
        <div className="flex flex-col gap-5">
          <div className="flex flex-col gap-2">
            <div style={{ color: T.muted, fontSize: "0.75rem" }}>LC#{problem.lcNumber}</div>
            <div style={{ color: T.text, fontSize: "1.25rem", fontWeight: 700 }}>{problem.name}</div>
            <div className="flex flex-wrap gap-2">
              <span style={{ ...pillBase, background: DIFF_COLOR[problem.difficulty] + "22", color: DIFF_COLOR[problem.difficulty] }}>
                {problem.difficulty}
              </span>
              <span style={{ ...pillBase, background: T.orange + "22", color: T.orange }}>
                {problem.category}
              </span>
              {problem.patternTags && problem.patternTags.map(tag => (
                <span
                  key={tag}
                  style={{ ...pillBase, background: "transparent", color: T.orange, border: `1px solid ${T.orange}` }}
                >
                  {tag}
                </span>
              ))}
            </div>
          </div>

          <div style={{ color: T.muted, fontStyle: "italic", fontSize: "0.95rem" }}>
            Can you recall the approach?
          </div>

          <div className="flex gap-3">
            <button
              onClick={() => transition("insight")}
              style={{
                flex: 1,
                padding: "10px",
                borderRadius: "8px",
                border: "none",
                background: T.blue,
                color: T.bg,
                fontWeight: 700,
                cursor: "pointer",
                fontSize: "0.95rem",
              }}
            >
              Flip
            </button>
            <a
              href={problem.url}
              target="_blank"
              rel="noopener noreferrer"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                padding: "10px 16px",
                borderRadius: "8px",
                background: T.elevated,
                color: T.muted,
                textDecoration: "none",
                fontSize: "0.85rem",
              }}
            >
              <ExternalLink size={14} /> LeetCode
            </a>
          </div>
        </div>
      )}

      {/* ── Phase: insight ── */}
      {phase === "insight" && (
        <div className="flex flex-col gap-5">
          <div style={{ color: T.muted, fontSize: "0.8rem", fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.05em" }}>
            Key Insight
          </div>
          {problem.keyInsight ? (
            <div style={{ color: T.green, fontSize: "1.15rem", fontWeight: 600, lineHeight: 1.5 }}>
              {problem.keyInsight}
            </div>
          ) : (
            <div style={{ color: T.muted, fontStyle: "italic" }}>
              No insight yet — add one from the Problems tab
            </div>
          )}
          <div className="flex gap-3">
            <button onClick={() => transition("details")} style={{ ...rateBtn, background: T.blue + "22", color: T.blue }}>
              Show more
            </button>
            <button onClick={() => transition("rate")} style={rateBtn}>
              Rate
            </button>
          </div>
        </div>
      )}

      {/* ── Phase: details ── */}
      {phase === "details" && (
        <div className="flex flex-col gap-4">
          {problem.notes && (
            <div>
              <div style={{ color: T.muted, fontSize: "0.75rem", marginBottom: "4px" }}>Notes</div>
              <div style={{ color: T.text, fontSize: "0.9rem", lineHeight: 1.6 }}>{problem.notes}</div>
            </div>
          )}
          {problem.edgeCases && (
            <div>
              <div style={{ color: T.muted, fontSize: "0.75rem", marginBottom: "4px" }}>Edge Cases</div>
              <div style={{ color: T.yellow, fontSize: "0.9rem", lineHeight: 1.6 }}>{problem.edgeCases}</div>
            </div>
          )}
          {(problem.complexity?.time || problem.complexity?.space) && (
            <div className="flex gap-4">
              {problem.complexity?.time && (
                <div>
                  <span style={{ color: T.muted, fontSize: "0.75rem" }}>Time: </span>
                  <span style={{ color: T.text, fontSize: "0.85rem" }}>{problem.complexity.time}</span>
                </div>
              )}
              {problem.complexity?.space && (
                <div>
                  <span style={{ color: T.muted, fontSize: "0.75rem" }}>Space: </span>
                  <span style={{ color: T.text, fontSize: "0.85rem" }}>{problem.complexity.space}</span>
                </div>
              )}
            </div>
          )}
          <div className="flex gap-3">
            <button onClick={() => transition("template")} style={{ ...rateBtn, background: T.purple + "22", color: T.purple }}>
              Show template
            </button>
            <button onClick={() => transition("rate")} style={rateBtn}>
              Rate
            </button>
          </div>
        </div>
      )}

      {/* ── Phase: template ── */}
      {phase === "template" && (
        <div className="flex flex-col gap-4">
          <div style={{ color: T.muted, fontSize: "0.75rem", fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.05em" }}>
            Pattern Template: {problem.patternTags?.[0] || "—"}
          </div>
          {matchedPattern ? (
            <CodeBlock code={matchedPattern.codeTemplate} />
          ) : (
            <div style={{ color: T.muted, fontStyle: "italic" }}>No pattern template available</div>
          )}
          <div>
            <button onClick={() => transition("rate")} style={{ ...rateBtn, background: T.blue + "22", color: T.blue }}>
              Rate
            </button>
          </div>
        </div>
      )}

      {/* ── Phase: rate ── */}
      {phase === "rate" && (
        <div className="flex flex-col gap-5">
          <div style={{ color: T.text, fontSize: "1rem", fontWeight: 600 }}>How confident are you?</div>

          {/* Confidence dots */}
          <div className="flex gap-3 justify-center">
            {[1, 2, 3, 4, 5].map(level => (
              <button
                key={level}
                onClick={() => setSelectedConfidence(level)}
                title={`Confidence ${level}`}
                style={{
                  width: "36px",
                  height: "36px",
                  borderRadius: "50%",
                  border: "none",
                  cursor: "pointer",
                  background: level <= selectedConfidence ? T.purple : T.elevated,
                  transition: "background 120ms",
                  transform: level <= selectedConfidence ? "scale(1.1)" : "scale(1)",
                }}
              />
            ))}
          </div>

          {/* Stumbled On — shown if confidence is low */}
          {selectedConfidence > 0 && selectedConfidence <= 2 && (
            <div>
              <div style={{ color: T.muted, fontSize: "0.8rem", marginBottom: "8px" }}>What tripped you up?</div>
              <div className="flex flex-wrap gap-2">
                {STUMBLE_REASONS.map(reason => {
                  const active = selectedStumbles.includes(reason)
                  return (
                    <button
                      key={reason}
                      onClick={() => toggleStumble(reason)}
                      style={{
                        padding: "5px 12px",
                        borderRadius: "9999px",
                        border: `1px solid ${active ? T.pink : T.muted}`,
                        background: active ? T.pink + "22" : "transparent",
                        color: active ? T.pink : T.muted,
                        fontSize: "0.8rem",
                        cursor: "pointer",
                        transition: "all 120ms",
                      }}
                    >
                      {reason}
                    </button>
                  )
                })}
              </div>
            </div>
          )}

          <button
            onClick={handleNext}
            disabled={selectedConfidence === 0}
            style={{
              padding: "12px",
              borderRadius: "8px",
              border: "none",
              background: selectedConfidence > 0 ? T.green : T.elevated,
              color: selectedConfidence > 0 ? T.bg : T.muted,
              fontWeight: 700,
              cursor: selectedConfidence > 0 ? "pointer" : "not-allowed",
              fontSize: "0.95rem",
              transition: "all 150ms",
            }}
          >
            Next
          </button>
        </div>
      )}

    </div>
  )
}

// ─────────────────────────────────────────────────────────────
// TodayQueue — spaced repetition queue with RevisionCard
// ─────────────────────────────────────────────────────────────
function TodayQueue({ problems, patterns, settings, dispatch }) {
  const [currentIndex, setCurrentIndex] = useState(0)
  const [completedIds, setCompletedIds] = useState(new Set())

  // Build today's queue
  const queue = useMemo(() => {
    const patternSuccessRates = SREngine.getPatternSuccessRates(problems)
    const allDue = SREngine.getTodayQueue(problems, patternSuccessRates, settings.dailyBudget || 5)
    return allDue.filter(p => !completedIds.has(p.id))
  }, [problems, settings.dailyBudget, completedIds])

  // Active problem for current card
  const currentProblem = queue[currentIndex] || null

  // Total done this session
  const doneCount = completedIds.size

  // Progress bar over the full original queue size
  const totalCount = doneCount + queue.length
  const progressPct = totalCount > 0 ? (doneCount / totalCount) * 100 : 0

  const handleComplete = useCallback(({ problemId, confidence, stumbledOn }) => {
    const problem = problems.find(p => p.id === problemId)
    if (!problem) return

    // Build revision entry
    const revisionEntry = {
      date: new Date().toISOString(),
      confidence,
      stumbledOn,
    }

    // Calculate spaced repetition schedule
    const overdueDays = problem.nextRevisionDate
      ? Math.max(0, Math.floor((Date.now() - new Date(problem.nextRevisionDate).getTime()) / 86400000))
      : 0

    const previousInterval = problem.lastSolvedDate && problem.nextRevisionDate
      ? Math.max(0, Math.floor((new Date(problem.nextRevisionDate).getTime() - new Date(problem.lastSolvedDate).getTime()) / 86400000))
      : null

    const srResult = SREngine.calculateNextReview(confidence, previousInterval, overdueDays)

    // Dispatch update
    dispatch({
      type: ACTIONS.UPDATE_PROBLEM,
      payload: {
        id: problemId,
        changes: {
          confidence,
          lastSolvedDate: new Date().toISOString(),
          nextRevisionDate: srResult.nextRevisionDate,
          revisionHistory: [...(problem.revisionHistory || []), revisionEntry],
        },
      },
    })

    // Mark as completed and advance
    setCompletedIds(prev => new Set([...prev, problemId]))
    setCurrentIndex(prev => Math.max(0, prev)) // will auto-adjust as queue shrinks
  }, [problems, dispatch])

  return (
    <div className="flex flex-col gap-5" style={{ minHeight: "400px" }}>

      {/* ── Header ── */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <div style={{ color: T.text, fontSize: "1.1rem", fontWeight: 700 }}>Today's Queue</div>
          {totalCount > 0 && (
            <div style={{ color: T.muted, fontSize: "0.85rem" }}>
              {doneCount} of {totalCount} done
            </div>
          )}
        </div>

        {/* Progress bar */}
        {totalCount > 0 && (
          <div
            style={{
              height: "6px",
              borderRadius: "3px",
              background: T.elevated,
              overflow: "hidden",
            }}
          >
            <div
              style={{
                height: "100%",
                width: `${progressPct}%`,
                background: T.green,
                borderRadius: "3px",
                transition: "width 300ms ease",
              }}
            />
          </div>
        )}
      </div>

      {/* ── Empty states ── */}
      {queue.length === 0 && doneCount === 0 && (
        <div
          className="flex flex-col items-center gap-3"
          style={{
            padding: "48px 24px",
            background: T.surface,
            borderRadius: "12px",
            textAlign: "center",
          }}
        >
          <div style={{ color: T.green }}>
            <Check size={40} />
          </div>
          <div style={{ color: T.text, fontSize: "1rem", fontWeight: 600 }}>
            Nothing due today. You're on track.
          </div>
          <div style={{ color: T.muted, fontSize: "0.85rem" }}>
            Keep up the momentum — come back tomorrow!
          </div>
        </div>
      )}

      {queue.length === 0 && doneCount > 0 && (
        <div
          className="flex flex-col items-center gap-3"
          style={{
            padding: "48px 24px",
            background: T.surface,
            borderRadius: "12px",
            textAlign: "center",
          }}
        >
          <div style={{ color: T.purple }}>
            <Zap size={40} />
          </div>
          <div style={{ color: T.text, fontSize: "1rem", fontWeight: 600 }}>
            All caught up! Practice a weak pattern?
          </div>
          <div style={{ color: T.muted, fontSize: "0.85rem" }}>
            Head to Mock Interview to drill a specific pattern.
          </div>
        </div>
      )}

      {/* ── Active card ── */}
      {queue.length > 0 && currentProblem && (
        <RevisionCard
          key={currentProblem.id}
          problem={currentProblem}
          patterns={patterns}
          onComplete={handleComplete}
        />
      )}

    </div>
  )
}

// === VIEWS & APP ROOT (Dashboard, PatternLibrary, MockInterview, ImportExport, App) ===
// === 06_views_and_app.js ===
// Views: Dashboard, PatternLibrary, MockInterview, ImportExport, App (root)

const TABS = [
  { id: 'dashboard', label: 'Dashboard', icon: Target },
  { id: 'problems', label: 'Problems', icon: BookOpen },
  { id: 'today', label: 'Today', icon: Zap },
  { id: 'patterns', label: 'Patterns', icon: Shuffle },
  { id: 'mock', label: 'Mock', icon: Play },
  { id: 'settings', label: 'Settings', icon: Settings },
];

// ─── Dashboard ───────────────────────────────────────────────────────────────
function Dashboard({ problems, patterns, settings, dispatch, onTabChange }) {
  const stats = useMemo(() => {
    const now = new Date();
    const weekStart = new Date(now);
    weekStart.setDate(now.getDate() - now.getDay());
    weekStart.setHours(0, 0, 0, 0);
    const weekEnd = new Date(weekStart);
    weekEnd.setDate(weekStart.getDate() + 7);

    const todayStr = now.toISOString().slice(0, 10);

    let doneThisWeek = 0;
    let scheduledThisWeek = 0;
    let dueToday = 0;
    let overdue = 0;
    let solved = 0;

    problems.forEach(p => {
      if (p.status === "Solved") solved++;
      if (p.nextRevisionDate) {
        const nr = new Date(p.nextRevisionDate);
        const nrStr = p.nextRevisionDate.slice(0, 10);
        if (nr >= weekStart && nr < weekEnd) scheduledThisWeek++;
        if (nrStr === todayStr) dueToday++;
        if (nrStr < todayStr) overdue++;
      }
      if (p.lastSolvedDate) {
        const lr = new Date(p.lastSolvedDate);
        if (lr >= weekStart && lr < weekEnd) doneThisWeek++;
      }
    });

    return { doneThisWeek, scheduledThisWeek, dueToday, overdue, solved, total: problems.length };
  }, [problems]);

  const catchUpInfo = useMemo(() => SREngine.getCatchUpInfo(problems, settings.dailyBudget), [problems, settings]);

  const interviewCountdown = useMemo(() => {
    if (!settings.interviewDate) return null;
    const today = new Date();
    const interview = new Date(settings.interviewDate);
    const days = Math.ceil((interview - today) / (1000 * 60 * 60 * 24));
    const unsolved = problems.filter(p => p.status !== "Solved").length;
    const pace = days > 0 ? Math.ceil(unsolved / days) : unsolved;
    return { days, unsolved, pace };
  }, [settings.interviewDate, problems]);

  const difficultyData = useMemo(() => {
    const counts = { Easy: 0, Medium: 0, Hard: 0 };
    problems.forEach(p => {
      if (p.status === "Solved" && counts[p.difficulty] !== undefined) {
        counts[p.difficulty]++;
      }
    });
    const total = counts.Easy + counts.Medium + counts.Hard;
    return {
      chartData: [
        { name: 'Easy', value: counts.Easy, color: T.green },
        { name: 'Medium', value: counts.Medium, color: T.yellow },
        { name: 'Hard', value: counts.Hard, color: T.pink },
      ],
      easyPct: total > 0 ? Math.round((counts.Easy / total) * 100) : 0,
      total,
    };
  }, [problems]);

  const categoryProgress = useMemo(() => {
    const map = {};
    CATEGORIES.forEach(c => { map[c] = { solved: 0, total: 0 }; });
    problems.forEach(p => {
      if (map[p.category]) {
        map[p.category].total++;
        if (p.status === "Solved") map[p.category].solved++;
      }
    });
    return CATEGORIES.map(c => ({ name: c, ...map[c] })).filter(c => c.total > 0);
  }, [problems]);

  const weakestPatterns = useMemo(() => {
    const rates = SREngine.getPatternSuccessRates(problems);
    return patterns
      .map(pat => {
        const linked = problems.filter(p => (p.patternTags || []).includes(pat.name));
        const rate = rates[pat.name] !== undefined ? Math.round(rates[pat.name] * 100) : 0;
        return { ...pat, rate, linkedCount: linked.length };
      })
      .filter(p => p.linkedCount > 0)
      .sort((a, b) => a.rate - b.rate)
      .slice(0, 3);
  }, [patterns, problems]);

  const todayPreview = useMemo(() => {
    const rates = SREngine.getPatternSuccessRates(problems);
    return SREngine.getTodayQueue(problems, rates, settings.dailyBudget).slice(0, 3);
  }, [problems, settings]);

  const StatCard = ({ label, value, color, subtitle }) => (
    <div
      className="rounded-xl p-4 flex flex-col gap-1"
      style={{ background: T.surface, border: `1px solid ${T.elevated}` }}
    >
      <span style={{ color: T.muted, fontSize: 12 }}>{label}</span>
      <span style={{ color: color || T.text, fontSize: 28, fontWeight: 700 }}>{value}</span>
      {subtitle && <span style={{ color: T.muted, fontSize: 11 }}>{subtitle}</span>}
    </div>
  );

  return (
    <div className="flex flex-col gap-6 p-6 max-w-5xl mx-auto w-full">
      {/* Stats Row */}
      <div className="grid grid-cols-2 gap-3" style={{ gridTemplateColumns: 'repeat(4, 1fr)' }}>
        <StatCard label="Done This Week" value={stats.doneThisWeek} subtitle={`of ${stats.scheduledThisWeek} scheduled`} />
        <StatCard label="Due Today" value={stats.dueToday} color={T.blue} />
        <StatCard label="Overdue" value={stats.overdue} color={stats.overdue > 0 ? T.pink : T.text} />
        <StatCard label="Solved" value={`${stats.solved}/${stats.total}`} subtitle="problems" />
      </div>

      {/* Solved Progress Bar */}
      <div
        className="rounded-xl p-4"
        style={{ background: T.surface, border: `1px solid ${T.elevated}` }}
      >
        <div className="flex justify-between mb-2">
          <span style={{ color: T.text, fontSize: 14, fontWeight: 600 }}>Overall Progress</span>
          <span style={{ color: T.muted, fontSize: 13 }}>{stats.solved} / {stats.total}</span>
        </div>
        <div className="rounded-full overflow-hidden" style={{ background: T.bg, height: 10 }}>
          <div
            className="h-full rounded-full transition-all"
            style={{
              width: stats.total > 0 ? `${(stats.solved / stats.total) * 100}%` : '0%',
              background: T.blue,
            }}
          />
        </div>
      </div>

      {/* Catch-Up Banner */}
      {catchUpInfo && catchUpInfo.showBanner && (
        <div
          className="rounded-xl p-4 flex items-center justify-between gap-4"
          style={{ background: `${T.yellow}18`, border: `1px solid ${T.yellow}40` }}
        >
          <div className="flex items-center gap-3">
            <AlertTriangle size={20} color={T.yellow} />
            <div>
              <div style={{ color: T.text, fontWeight: 600, fontSize: 14 }}>
                You have {catchUpInfo.overdueCount} overdue problems
              </div>
              <div style={{ color: T.muted, fontSize: 12 }}>
                You have {catchUpInfo.overdueCount} overdue reviews. At {settings.dailyBudget}/day, you'll catch up in ~{catchUpInfo.daysToRecover} days.
              </div>
            </div>
          </div>
          <div className="flex gap-2">
            <button
              className="rounded-lg px-3 py-1.5"
              style={{ background: `${T.yellow}30`, color: T.yellow, fontSize: 12, border: 'none', cursor: 'pointer' }}
              onClick={() => dispatch({ type: ACTIONS.UPDATE_SETTINGS, payload: { dailyBudget: (settings.dailyBudget || 5) + 3 } })}
            >
              Bump Budget
            </button>
            <button
              className="rounded-lg px-3 py-1.5"
              style={{ background: `${T.green}20`, color: T.green, fontSize: 12, border: 'none', cursor: 'pointer' }}
              onClick={() => dispatch({ type: ACTIONS.FORGIVE_EASY })}
            >
              Forgive Easy
            </button>
          </div>
        </div>
      )}

      {/* Interview Countdown */}
      {interviewCountdown && (
        <div
          className="rounded-xl p-4 flex items-center gap-4"
          style={{ background: `${T.blue}15`, border: `1px solid ${T.blue}40` }}
        >
          <Calendar size={22} color={T.blue} />
          <div className="flex-1">
            <div style={{ color: T.text, fontWeight: 600, fontSize: 14 }}>
              Interview in {interviewCountdown.days} day{interviewCountdown.days !== 1 ? 's' : ''}
            </div>
            <div style={{ color: T.muted, fontSize: 12 }}>
              {interviewCountdown.unsolved} unsolved — need ~{interviewCountdown.pace}/day to clear them all
            </div>
          </div>
          {interviewCountdown.days <= 7 && (
            <div
              className="rounded-lg px-3 py-1"
              style={{ background: `${T.pink}20`, color: T.pink, fontSize: 12 }}
            >
              Final stretch!
            </div>
          )}
        </div>
      )}

      {/* Middle row: Donut + Category Bars */}
      <div className="grid gap-4" style={{ gridTemplateColumns: '1fr 2fr' }}>
        {/* Difficulty Donut */}
        <div
          className="rounded-xl p-4 flex flex-col gap-2"
          style={{ background: T.surface, border: `1px solid ${T.elevated}` }}
        >
          <span style={{ color: T.text, fontWeight: 600, fontSize: 14 }}>Difficulty Mix</span>
          {difficultyData.total === 0 ? (
            <div style={{ color: T.muted, fontSize: 13, textAlign: 'center', marginTop: 16 }}>
              No solved problems yet
            </div>
          ) : (
            <>
              <ResponsiveContainer width="100%" height={140}>
                <PieChart>
                  <Pie
                    data={difficultyData.chartData}
                    cx="50%"
                    cy="50%"
                    innerRadius={38}
                    outerRadius={58}
                    paddingAngle={3}
                    dataKey="value"
                  >
                    {difficultyData.chartData.map((entry, idx) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Pie>
                </PieChart>
              </ResponsiveContainer>
              <div className="flex flex-col gap-1">
                {difficultyData.chartData.map(d => (
                  <div key={d.name} className="flex items-center gap-2">
                    <div className="rounded-full" style={{ width: 8, height: 8, background: d.color }} />
                    <span style={{ color: T.muted, fontSize: 11 }}>{d.name}: {d.value}</span>
                  </div>
                ))}
              </div>
              {difficultyData.easyPct > 40 && (
                <div
                  className="rounded-lg px-2 py-1 mt-1"
                  style={{ background: `${T.yellow}20`, color: T.yellow, fontSize: 11 }}
                >
                  Easy-heavy ({difficultyData.easyPct}%) — consider more M/H
                </div>
              )}
            </>
          )}
        </div>

        {/* Category Progress */}
        <div
          className="rounded-xl p-4 flex flex-col gap-3"
          style={{ background: T.surface, border: `1px solid ${T.elevated}` }}
        >
          <span style={{ color: T.text, fontWeight: 600, fontSize: 14 }}>Category Progress</span>
          <div className="flex flex-col gap-2 overflow-y-auto" style={{ maxHeight: 200 }}>
            {categoryProgress.map(cat => (
              <div key={cat.name}>
                <div className="flex justify-between mb-0.5">
                  <span style={{ color: T.muted, fontSize: 12 }}>{cat.name}</span>
                  <span style={{ color: T.muted, fontSize: 11 }}>{cat.solved}/{cat.total}</span>
                </div>
                <div className="rounded-full overflow-hidden" style={{ background: T.bg, height: 6 }}>
                  <div
                    className="h-full rounded-full transition-all"
                    style={{
                      width: cat.total > 0 ? `${(cat.solved / cat.total) * 100}%` : '0%',
                      background: T.blue,
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Bottom row: Weakest Patterns + Today Preview */}
      <div className="grid gap-4" style={{ gridTemplateColumns: '1fr 1fr' }}>
        {/* Weakest Patterns */}
        <div
          className="rounded-xl p-4 flex flex-col gap-3"
          style={{ background: T.surface, border: `1px solid ${T.elevated}` }}
        >
          <span style={{ color: T.text, fontWeight: 600, fontSize: 14 }}>Weakest Patterns</span>
          {weakestPatterns.length === 0 ? (
            <span style={{ color: T.muted, fontSize: 13 }}>No pattern data yet</span>
          ) : (
            weakestPatterns.map(pat => (
              <div
                key={pat.id}
                className="flex items-center gap-3 rounded-lg px-3 py-2 cursor-pointer"
                style={{ background: T.bg }}
                onClick={() => onTabChange && onTabChange('patterns')}
              >
                <div className="flex-1">
                  <div style={{ color: T.orange, fontSize: 13, fontWeight: 600 }}>{pat.name}</div>
                  {pat.topStumble && (
                    <div style={{ color: T.muted, fontSize: 11 }}>Top issue: {pat.topStumble}</div>
                  )}
                </div>
                <div
                  className="rounded-full px-2 py-0.5"
                  style={{
                    background: pat.rate < 40 ? `${T.pink}20` : `${T.green}20`,
                    color: pat.rate < 40 ? T.pink : T.green,
                    fontSize: 12,
                    fontWeight: 700,
                  }}
                >
                  {pat.rate}%
                </div>
              </div>
            ))
          )}
        </div>

        {/* Today's Preview */}
        <div
          className="rounded-xl p-4 flex flex-col gap-3"
          style={{ background: T.surface, border: `1px solid ${T.elevated}` }}
        >
          <div className="flex items-center justify-between">
            <span style={{ color: T.text, fontWeight: 600, fontSize: 14 }}>Today's Queue</span>
            <button
              className="rounded-lg px-3 py-1"
              style={{ background: `${T.blue}20`, color: T.blue, fontSize: 12, border: 'none', cursor: 'pointer' }}
              onClick={() => onTabChange && onTabChange('today')}
            >
              View All
            </button>
          </div>
          {todayPreview.length === 0 ? (
            <div
              className="rounded-lg p-3 text-center"
              style={{ background: `${T.green}15`, color: T.green, fontSize: 13 }}
            >
              All caught up for today!
            </div>
          ) : (
            todayPreview.map(p => (
              <div
                key={p.id}
                className="flex items-center gap-2 rounded-lg px-3 py-2"
                style={{ background: T.bg }}
              >
                <div
                  className="rounded px-2 py-0.5"
                  style={{
                    background: `${DIFF_COLOR[p.difficulty]}20`,
                    color: DIFF_COLOR[p.difficulty],
                    fontSize: 10,
                    fontWeight: 700,
                    minWidth: 40,
                    textAlign: 'center',
                  }}
                >
                  {p.difficulty[0]}
                </div>
                <span style={{ color: T.text, fontSize: 13 }} className="flex-1 truncate">{p.name}</span>
                {p.nextRevisionDate && new Date(p.nextRevisionDate).toISOString().slice(0, 10) < new Date().toISOString().slice(0, 10) && (
                  <span style={{ color: T.pink, fontSize: 10 }}>overdue</span>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

// ─── PatternLibrary ───────────────────────────────────────────────────────────
function PatternLibrary({ problems, patterns, dispatch }) {
  const [expandedId, setExpandedId] = useState(null);
  const [showForm, setShowForm] = useState(false);
  const [editingPattern, setEditingPattern] = useState(null);
  const [formData, setFormData] = useState({ name: '', description: '', template: '' });

  const patternStats = useMemo(() => {
    return patterns.map(pat => {
      const linked = problems.filter(p => (p.patternTags || []).includes(pat.name));
      const solved = linked.filter(p => p.status === "Solved").length;
      const rate = linked.length > 0 ? Math.round((solved / linked.length) * 100) : 0;
      return { ...pat, linkedCount: linked.length, solved, rate, linkedProblems: linked };
    });
  }, [patterns, problems]);

  function openEditForm(pat) {
    setEditingPattern(pat.id);
    setFormData({ name: pat.name, description: pat.description || '', template: pat.codeTemplate || '' });
    setShowForm(true);
  }

  function handleFormSubmit() {
    if (!formData.name.trim()) return;
    if (editingPattern) {
      dispatch({ type: ACTIONS.UPDATE_PATTERN, payload: { id: editingPattern, name: formData.name, description: formData.description, codeTemplate: formData.template } });
    } else {
      dispatch({ type: ACTIONS.ADD_PATTERN, payload: { id: crypto.randomUUID(), name: formData.name, description: formData.description, codeTemplate: formData.template, isCustom: true } });
    }
    setShowForm(false);
    setEditingPattern(null);
    setFormData({ name: '', description: '', template: '' });
  }

  function handleDeletePattern(id) {
    if (window.confirm('Delete this custom pattern?')) {
      dispatch({ type: ACTIONS.DELETE_PATTERN, payload: id });
    }
  }

  return (
    <div className="flex flex-col gap-4 p-6 max-w-5xl mx-auto w-full">
      <div className="flex items-center justify-between">
        <h2 style={{ color: T.text, fontSize: 20, fontWeight: 700 }}>Pattern Library</h2>
        <button
          className="flex items-center gap-2 rounded-lg px-4 py-2"
          style={{ background: T.blue, color: '#fff', border: 'none', cursor: 'pointer', fontSize: 14 }}
          onClick={() => { setShowForm(true); setEditingPattern(null); setFormData({ name: '', description: '', template: '' }); }}
        >
          <Plus size={16} /> Add Pattern
        </button>
      </div>

      {/* Add/Edit Form */}
      {showForm && (
        <div
          className="rounded-xl p-5 flex flex-col gap-3"
          style={{ background: T.surface, border: `1px solid ${T.elevated}` }}
        >
          <h3 style={{ color: T.text, fontWeight: 600, fontSize: 16 }}>
            {editingPattern ? 'Edit Pattern' : 'New Pattern'}
          </h3>
          <input
            className="rounded-lg px-3 py-2"
            style={{ background: T.bg, border: `1px solid ${T.elevated}`, color: T.text, fontSize: 14, outline: 'none' }}
            placeholder="Pattern name"
            value={formData.name}
            onChange={e => setFormData(p => ({ ...p, name: e.target.value }))}
          />
          <textarea
            className="rounded-lg px-3 py-2"
            style={{ background: T.bg, border: `1px solid ${T.elevated}`, color: T.text, fontSize: 14, outline: 'none', resize: 'vertical', minHeight: 60 }}
            placeholder="Description"
            value={formData.description}
            onChange={e => setFormData(p => ({ ...p, description: e.target.value }))}
          />
          <textarea
            className="rounded-lg px-3 py-2"
            style={{ background: T.bg, border: `1px solid ${T.elevated}`, color: T.text, fontSize: 13, outline: 'none', resize: 'vertical', minHeight: 80, fontFamily: FONT }}
            placeholder="Code template (optional)"
            value={formData.template}
            onChange={e => setFormData(p => ({ ...p, template: e.target.value }))}
          />
          <div className="flex gap-2 justify-end">
            <button
              className="rounded-lg px-4 py-2"
              style={{ background: T.bg, color: T.muted, border: `1px solid ${T.elevated}`, cursor: 'pointer', fontSize: 14 }}
              onClick={() => { setShowForm(false); setEditingPattern(null); }}
            >
              Cancel
            </button>
            <button
              className="rounded-lg px-4 py-2"
              style={{ background: T.blue, color: '#fff', border: 'none', cursor: 'pointer', fontSize: 14 }}
              onClick={handleFormSubmit}
            >
              {editingPattern ? 'Save Changes' : 'Add Pattern'}
            </button>
          </div>
        </div>
      )}

      {/* Pattern Grid */}
      <div className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))' }}>
        {patternStats.map(pat => {
          const isExpanded = expandedId === pat.id;
          return (
            <div
              key={pat.id}
              className="rounded-xl flex flex-col"
              style={{ background: T.surface, border: `1px solid ${isExpanded ? T.orange : T.elevated}`, transition: 'border-color 0.2s' }}
            >
              {/* Card Header */}
              <div
                className="flex items-start justify-between p-4 cursor-pointer"
                onClick={() => setExpandedId(isExpanded ? null : pat.id)}
              >
                <div className="flex-1">
                  <div style={{ color: T.orange, fontWeight: 700, fontSize: 15 }}>{pat.name}</div>
                  <div style={{ color: T.muted, fontSize: 12, marginTop: 2 }}>
                    {pat.linkedCount} problem{pat.linkedCount !== 1 ? 's' : ''}
                    {pat.topStumble && ` · ${pat.topStumble}`}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <div
                    className="rounded-full px-2 py-0.5"
                    style={{
                      background: pat.rate < 40 ? `${T.pink}20` : pat.rate < 70 ? `${T.yellow}20` : `${T.green}20`,
                      color: pat.rate < 40 ? T.pink : pat.rate < 70 ? T.yellow : T.green,
                      fontSize: 12,
                      fontWeight: 700,
                    }}
                  >
                    {pat.rate}%
                  </div>
                  {isExpanded ? <ChevronUp size={16} color={T.muted} /> : <ChevronDown size={16} color={T.muted} />}
                </div>
              </div>

              {/* Success Rate Bar */}
              <div className="px-4 pb-3">
                <div className="rounded-full overflow-hidden" style={{ background: T.bg, height: 5 }}>
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${pat.rate}%`,
                      background: pat.rate < 40 ? T.pink : pat.rate < 70 ? T.yellow : T.green,
                      transition: 'width 0.3s',
                    }}
                  />
                </div>
              </div>

              {/* Expanded View */}
              {isExpanded && (
                <div className="flex flex-col gap-3 px-4 pb-4 border-t" style={{ borderColor: T.elevated }}>
                  <div className="pt-3" />
                  {pat.description && (
                    <p style={{ color: T.muted, fontSize: 13, lineHeight: 1.5 }}>{pat.description}</p>
                  )}
                  {pat.codeTemplate && (
                    <div>
                      <div style={{ color: T.muted, fontSize: 11, marginBottom: 4 }}>TEMPLATE</div>
                      <CodeBlock code={pat.codeTemplate} />
                    </div>
                  )}
                  {/* Linked Problems */}
                  {pat.linkedProblems.length > 0 && (
                    <div>
                      <div style={{ color: T.muted, fontSize: 11, marginBottom: 4 }}>LINKED PROBLEMS</div>
                      <div className="flex flex-col gap-1">
                        {pat.linkedProblems.map(p => (
                          <div key={p.id} className="flex items-center gap-2">
                            <div
                              className="rounded px-1.5 py-0.5"
                              style={{
                                background: `${DIFF_COLOR[p.difficulty]}20`,
                                color: DIFF_COLOR[p.difficulty],
                                fontSize: 10,
                                fontWeight: 700,
                              }}
                            >
                              {p.difficulty[0]}
                            </div>
                            <span style={{ color: T.text, fontSize: 13 }} className="truncate flex-1">{p.name}</span>
                            <div
                              className="rounded-full w-2 h-2"
                              style={{ background: p.status === "Solved" ? T.green : T.elevated }}
                            />
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                  {/* Actions */}
                  <div className="flex gap-2 mt-1 flex-wrap">
                    <button
                      className="rounded-lg px-3 py-1.5 flex items-center gap-1"
                      style={{ background: `${T.blue}20`, color: T.blue, border: 'none', cursor: 'pointer', fontSize: 12 }}
                      onClick={() => {
                        const weakest = pat.linkedProblems.sort((a, b) => (a.confidence || 0) - (b.confidence || 0))[0];
                        if (weakest) dispatch({ type: ACTIONS.SELECT_PROBLEM, payload: weakest.id });
                      }}
                    >
                      <Play size={12} /> Practice
                    </button>
                    <button
                      className="rounded-lg px-3 py-1.5"
                      style={{ background: T.bg, color: T.muted, border: `1px solid ${T.elevated}`, cursor: 'pointer', fontSize: 12 }}
                      onClick={() => openEditForm(pat)}
                    >
                      Edit
                    </button>
                    {pat.isCustom && (
                      <button
                        className="rounded-lg px-3 py-1.5"
                        style={{ background: `${T.pink}15`, color: T.pink, border: 'none', cursor: 'pointer', fontSize: 12 }}
                        onClick={() => handleDeletePattern(pat.id)}
                      >
                        Delete
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ─── MockInterview ────────────────────────────────────────────────────────────
function MockInterview({ problems, patterns, settings, dispatch }) {
  const [phase, setPhase] = useState('setup');
  const [selectedDifficulties, setSelectedDifficulties] = useState(['Medium', 'Hard']);
  const [selectedPatterns, setSelectedPatterns] = useState([]);
  const [timerMinutes, setTimerMinutes] = useState(30);
  const [timeLeft, setTimeLeft] = useState(null);
  const [currentProblem, setCurrentProblem] = useState(null);
  const [reviewResult, setReviewResult] = useState(null);
  const intervalRef = useRef(null);

  // Pre-select 3 weakest patterns on mount
  useEffect(() => {
    const rates = SREngine.getPatternSuccessRates(problems);
    const weakest = patterns
      .map(pat => {
        const linked = problems.filter(p => (p.patternTags || []).includes(pat.name));
        const rate = rates[pat.name] || 0;
        return { name: pat.name, rate, count: linked.length };
      })
      .filter(p => p.count > 0)
      .sort((a, b) => a.rate - b.rate)
      .slice(0, 3)
      .map(p => p.name);
    setSelectedPatterns(weakest);
  }, [patterns, problems]);

  function toggleDifficulty(d) {
    setSelectedDifficulties(prev =>
      prev.includes(d) ? prev.filter(x => x !== d) : [...prev, d]
    );
  }

  function togglePattern(id) {
    setSelectedPatterns(prev =>
      prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
    );
  }

  function handleGo() {
    const pool = problems.filter(p => {
      const diffOk = selectedDifficulties.includes(p.difficulty);
      const patOk = selectedPatterns.length === 0 || (p.patternTags || []).some(tag => selectedPatterns.includes(tag));
      return diffOk && patOk;
    });
    if (pool.length === 0) return;
    const problem = pool[Math.floor(Math.random() * pool.length)];
    setCurrentProblem(problem);
    setTimeLeft(timerMinutes * 60);
    setPhase('solving');
  }

  // Countdown
  useEffect(() => {
    if (phase === 'solving' && timeLeft !== null) {
      intervalRef.current = setInterval(() => {
        setTimeLeft(prev => {
          if (prev <= 1) {
            clearInterval(intervalRef.current);
            setPhase('review');
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
    }
    return () => clearInterval(intervalRef.current);
  }, [phase]);

  function handleDone() {
    clearInterval(intervalRef.current);
    setPhase('review');
  }

  function handleComplete({ problemId, confidence, stumbledOn }) {
    const problem = problems.find(p => p.id === problemId);
    if (!problem) return;
    const revisionEntry = { date: new Date().toISOString(), confidence, stumbledOn };
    const overdueDays = problem.nextRevisionDate
      ? Math.max(0, Math.floor((Date.now() - new Date(problem.nextRevisionDate).getTime()) / 86400000))
      : 0;
    const previousInterval = problem.lastSolvedDate && problem.nextRevisionDate
      ? Math.max(0, Math.floor((new Date(problem.nextRevisionDate).getTime() - new Date(problem.lastSolvedDate).getTime()) / 86400000))
      : null;
    const srResult = SREngine.calculateNextReview(confidence, previousInterval, overdueDays);
    dispatch({
      type: ACTIONS.UPDATE_PROBLEM,
      payload: {
        id: problemId,
        changes: {
          confidence,
          lastSolvedDate: new Date().toISOString(),
          nextRevisionDate: srResult.nextRevisionDate,
          revisionHistory: [...(problem.revisionHistory || []), revisionEntry],
        },
      },
    });
    setReviewResult({ confidence });
    setTimeout(() => { setPhase('setup'); setReviewResult(null); setCurrentProblem(null); setTimeLeft(null); }, 1500);
  }

  const formatTime = (secs) => {
    if (secs == null) return '00:00';
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const timerColor = timeLeft !== null && timeLeft < 300 ? T.pink : T.blue;

  // ── Setup Phase ──
  if (phase === 'setup') {
    return (
      <div className="flex flex-col gap-6 p-6 max-w-2xl mx-auto w-full">
        <h2 style={{ color: T.text, fontSize: 20, fontWeight: 700 }}>Mock Interview</h2>

        {/* Difficulty */}
        <div
          className="rounded-xl p-4 flex flex-col gap-3"
          style={{ background: T.surface, border: `1px solid ${T.elevated}` }}
        >
          <div style={{ color: T.text, fontWeight: 600, fontSize: 14 }}>Difficulty</div>
          <div className="flex gap-3">
            {DIFFICULTIES.map(d => (
              <button
                key={d}
                className="rounded-lg px-4 py-2 flex-1"
                style={{
                  background: selectedDifficulties.includes(d) ? `${DIFF_COLOR[d]}25` : T.bg,
                  color: selectedDifficulties.includes(d) ? DIFF_COLOR[d] : T.muted,
                  border: `1.5px solid ${selectedDifficulties.includes(d) ? DIFF_COLOR[d] : T.elevated}`,
                  cursor: 'pointer',
                  fontWeight: 600,
                  fontSize: 14,
                  transition: 'all 0.15s',
                }}
                onClick={() => toggleDifficulty(d)}
              >
                {d}
              </button>
            ))}
          </div>
        </div>

        {/* Pattern Select */}
        <div
          className="rounded-xl p-4 flex flex-col gap-3"
          style={{ background: T.surface, border: `1px solid ${T.elevated}` }}
        >
          <div style={{ color: T.text, fontWeight: 600, fontSize: 14 }}>
            Patterns
            <span style={{ color: T.muted, fontWeight: 400, fontSize: 12, marginLeft: 8 }}>
              (leave empty for all)
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            {patterns.map(pat => (
              <button
                key={pat.name}
                className="rounded-full px-3 py-1"
                style={{
                  background: selectedPatterns.includes(pat.name) ? `${T.orange}25` : T.bg,
                  color: selectedPatterns.includes(pat.name) ? T.orange : T.muted,
                  border: `1.5px solid ${selectedPatterns.includes(pat.name) ? T.orange : T.elevated}`,
                  cursor: 'pointer',
                  fontSize: 12,
                }}
                onClick={() => togglePattern(pat.name)}
              >
                {pat.name}
              </button>
            ))}
          </div>
        </div>

        {/* Timer */}
        <div
          className="rounded-xl p-4 flex flex-col gap-3"
          style={{ background: T.surface, border: `1px solid ${T.elevated}` }}
        >
          <div style={{ color: T.text, fontWeight: 600, fontSize: 14 }}>Time Limit</div>
          <div className="flex gap-3">
            {[25, 30, 45].map(m => (
              <button
                key={m}
                className="rounded-lg px-4 py-2 flex-1"
                style={{
                  background: timerMinutes === m ? `${T.blue}25` : T.bg,
                  color: timerMinutes === m ? T.blue : T.muted,
                  border: `1.5px solid ${timerMinutes === m ? T.blue : T.elevated}`,
                  cursor: 'pointer',
                  fontSize: 14,
                  fontWeight: 600,
                }}
                onClick={() => setTimerMinutes(m)}
              >
                {m} min
              </button>
            ))}
          </div>
        </div>

        <button
          className="rounded-xl py-3 flex items-center justify-center gap-2"
          style={{
            background: selectedDifficulties.length > 0 ? T.blue : T.elevated,
            color: '#fff',
            border: 'none',
            cursor: selectedDifficulties.length > 0 ? 'pointer' : 'not-allowed',
            fontSize: 16,
            fontWeight: 700,
          }}
          onClick={handleGo}
          disabled={selectedDifficulties.length === 0}
        >
          <Play size={18} /> Start Mock Interview
        </button>
      </div>
    );
  }

  // ── Solving Phase ──
  if (phase === 'solving' && currentProblem) {
    return (
      <div className="flex flex-col items-center gap-6 p-6 max-w-xl mx-auto w-full">
        {/* Timer */}
        <div
          className="rounded-2xl px-10 py-6 flex flex-col items-center gap-2"
          style={{
            background: `${timerColor}15`,
            border: `2px solid ${timerColor}50`,
            minWidth: 220,
          }}
        >
          <span style={{ color: T.muted, fontSize: 12 }}>TIME REMAINING</span>
          <span style={{ color: timerColor, fontSize: 56, fontWeight: 800, fontFamily: FONT, letterSpacing: '-2px' }}>
            {formatTime(timeLeft)}
          </span>
          {timeLeft < 300 && timeLeft > 0 && (
            <span style={{ color: T.pink, fontSize: 12 }}>Final 5 minutes!</span>
          )}
        </div>

        {/* Problem */}
        <div
          className="rounded-xl p-5 w-full flex flex-col gap-3"
          style={{ background: T.surface, border: `1px solid ${T.elevated}` }}
        >
          <div className="flex items-center gap-3">
            <div
              className="rounded px-2 py-0.5"
              style={{
                background: `${DIFF_COLOR[currentProblem.difficulty]}20`,
                color: DIFF_COLOR[currentProblem.difficulty],
                fontSize: 12,
                fontWeight: 700,
              }}
            >
              {currentProblem.difficulty}
            </div>
            <span style={{ color: T.muted, fontSize: 13 }}>{currentProblem.category}</span>
          </div>
          <h3 style={{ color: T.text, fontSize: 18, fontWeight: 700 }}>{currentProblem.name}</h3>
          {currentProblem.url && (
            <a
              href={currentProblem.url}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-2 rounded-lg px-3 py-2 w-fit"
              style={{ background: `${T.blue}15`, color: T.blue, fontSize: 13, textDecoration: 'none' }}
            >
              <ExternalLink size={14} /> Open in LeetCode
            </a>
          )}
        </div>

        <button
          className="rounded-xl py-3 px-8 flex items-center gap-2"
          style={{ background: T.green, color: '#fff', border: 'none', cursor: 'pointer', fontSize: 15, fontWeight: 700 }}
          onClick={handleDone}
        >
          <Check size={18} /> Done — Review
        </button>
      </div>
    );
  }

  // ── Review Phase ──
  if (phase === 'review' && currentProblem) {
    if (reviewResult) {
      return (
        <div className="flex flex-col items-center justify-center gap-4 p-6" style={{ minHeight: 300 }}>
          <Trophy size={48} color={T.yellow} />
          <div style={{ color: T.text, fontSize: 20, fontWeight: 700 }}>Review Logged!</div>
          <div style={{ color: T.muted, fontSize: 14 }}>Returning to setup…</div>
        </div>
      );
    }
    return (
      <div className="flex flex-col gap-4 p-6 max-w-2xl mx-auto w-full">
        <div style={{ color: T.muted, fontSize: 13 }}>Time's up — how did it go?</div>
        <RevisionCard problem={currentProblem} patterns={patterns} onComplete={handleComplete} />
      </div>
    );
  }

  return null;
}

// ─── ImportExport (Settings) ──────────────────────────────────────────────────
function ImportExport({ problems, patterns, settings, dispatch }) {
  const [showResetConfirm1, setShowResetConfirm1] = useState(false);
  const [showResetConfirm2, setShowResetConfirm2] = useState(false);
  const [showSeedConfirm, setShowSeedConfirm] = useState(false);
  const [importError, setImportError] = useState(null);
  const [budget, setBudget] = useState(String(settings.dailyBudget || 10));
  const [interviewDate, setInterviewDate] = useState(settings.interviewDate || '');
  const [customForm, setCustomForm] = useState({ title: '', difficulty: 'Medium', category: '', leetcodeUrl: '' });
  const fileInputRef = useRef(null);

  function handleSeedAll() {
    const hasData = problems.length > 0 || patterns.length > 0;
    if (hasData) { setShowSeedConfirm(true); return; }
    dispatch({ type: ACTIONS.SEED_ALL, payload: { problems: createSeededProblems(SEED_DATA), patterns: createSeededPatterns(PATTERN_DATA) } });
    setShowSeedConfirm(false);
  }

  function handleExport() {
    const data = JSON.stringify({ problems, patterns, settings, exportedAt: new Date().toISOString() }, null, 2);
    const blob = new Blob([data], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `revision-planner-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function handleImport(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const data = JSON.parse(ev.target.result);
        if (!data.problems || !Array.isArray(data.problems)) throw new Error('Invalid format: missing problems array');
        dispatch({ type: ACTIONS.SEED_ALL, payload: data });
        setImportError(null);
      } catch (err) {
        setImportError(err.message);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  }

  function handleSaveSettings() {
    const parsed = parseInt(budget, 10);
    dispatch({
      type: ACTIONS.UPDATE_SETTINGS,
      payload: {
        dailyBudget: isNaN(parsed) ? 10 : Math.max(1, Math.min(50, parsed)),
        interviewDate: interviewDate || null,
      },
    });
  }

  function handleAddCustomProblem() {
    if (!customForm.title.trim()) return;
    dispatch({
      type: ACTIONS.ADD_PROBLEM,
      payload: {
        id: crypto.randomUUID(),
        lcNumber: 0,
        name: customForm.title.trim(),
        url: customForm.leetcodeUrl || '',
        category: customForm.category || CATEGORIES[0],
        difficulty: customForm.difficulty,
        patternTags: [],
        status: "Not Started",
        confidence: 0,
        keyInsight: "",
        notes: "",
        complexity: { time: "", space: "" },
        edgeCases: "",
        revisionHistory: [],
        lastSolvedDate: null,
        nextRevisionDate: null,
        createdAt: new Date().toISOString(),
        isCustom: true,
      },
    });
    setCustomForm({ title: '', difficulty: 'Medium', category: '', leetcodeUrl: '' });
  }

  const SectionCard = ({ title, children }) => (
    <div
      className="rounded-xl p-5 flex flex-col gap-4"
      style={{ background: T.surface, border: `1px solid ${T.elevated}` }}
    >
      <div style={{ color: T.text, fontWeight: 700, fontSize: 15 }}>{title}</div>
      {children}
    </div>
  );

  return (
    <div className="flex flex-col gap-5 p-6 max-w-2xl mx-auto w-full">
      <h2 style={{ color: T.text, fontSize: 20, fontWeight: 700 }}>Settings</h2>

      {/* Daily Settings */}
      <SectionCard title="Review Settings">
        <div className="flex flex-col gap-1">
          <label style={{ color: T.muted, fontSize: 12 }}>Daily Budget (problems/day)</label>
          <input
            type="number"
            min="1"
            max="50"
            className="rounded-lg px-3 py-2"
            style={{ background: T.bg, border: `1px solid ${T.elevated}`, color: T.text, fontSize: 14, outline: 'none', width: 100 }}
            value={budget}
            onChange={e => setBudget(e.target.value)}
          />
        </div>
        <div className="flex flex-col gap-1">
          <label style={{ color: T.muted, fontSize: 12 }}>Interview Date (optional)</label>
          <input
            type="date"
            className="rounded-lg px-3 py-2"
            style={{ background: T.bg, border: `1px solid ${T.elevated}`, color: T.text, fontSize: 14, outline: 'none', width: 200 }}
            value={interviewDate}
            onChange={e => setInterviewDate(e.target.value)}
          />
        </div>
        <button
          className="rounded-lg px-4 py-2 w-fit"
          style={{ background: T.blue, color: '#fff', border: 'none', cursor: 'pointer', fontSize: 14 }}
          onClick={handleSaveSettings}
        >
          Save Settings
        </button>
      </SectionCard>

      {/* Add Custom Problem */}
      <SectionCard title="Add Custom Problem">
        <input
          className="rounded-lg px-3 py-2"
          style={{ background: T.bg, border: `1px solid ${T.elevated}`, color: T.text, fontSize: 14, outline: 'none' }}
          placeholder="Problem title"
          value={customForm.title}
          onChange={e => setCustomForm(p => ({ ...p, title: e.target.value }))}
        />
        <div className="flex gap-3">
          <select
            className="rounded-lg px-3 py-2 flex-1"
            style={{ background: T.bg, border: `1px solid ${T.elevated}`, color: T.text, fontSize: 14, outline: 'none' }}
            value={customForm.difficulty}
            onChange={e => setCustomForm(p => ({ ...p, difficulty: e.target.value }))}
          >
            {DIFFICULTIES.map(d => <option key={d} value={d}>{d}</option>)}
          </select>
          <select
            className="rounded-lg px-3 py-2 flex-1"
            style={{ background: T.bg, border: `1px solid ${T.elevated}`, color: T.text, fontSize: 14, outline: 'none' }}
            value={customForm.category}
            onChange={e => setCustomForm(p => ({ ...p, category: e.target.value }))}
          >
            <option value="">Category</option>
            {CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
          </select>
        </div>
        <input
          className="rounded-lg px-3 py-2"
          style={{ background: T.bg, border: `1px solid ${T.elevated}`, color: T.text, fontSize: 14, outline: 'none' }}
          placeholder="LeetCode URL (optional)"
          value={customForm.leetcodeUrl}
          onChange={e => setCustomForm(p => ({ ...p, leetcodeUrl: e.target.value }))}
        />
        <button
          className="rounded-lg px-4 py-2 w-fit flex items-center gap-2"
          style={{ background: T.green, color: '#fff', border: 'none', cursor: 'pointer', fontSize: 14 }}
          onClick={handleAddCustomProblem}
        >
          <Plus size={15} /> Add Problem
        </button>
      </SectionCard>

      {/* Load Top 150 */}
      <SectionCard title="Problem Library">
        <p style={{ color: T.muted, fontSize: 13 }}>
          Load the Top Interview 150 problems to get started quickly.
          {problems.length > 0 && ` (${problems.length} problems currently loaded)`}
        </p>
        {showSeedConfirm ? (
          <div
            className="rounded-lg p-3 flex flex-col gap-2"
            style={{ background: `${T.yellow}15`, border: `1px solid ${T.yellow}40` }}
          >
            <div style={{ color: T.yellow, fontSize: 13 }}>
              This will overwrite existing data. Are you sure?
            </div>
            <div className="flex gap-2">
              <button
                className="rounded-lg px-3 py-1.5"
                style={{ background: T.yellow, color: '#000', border: 'none', cursor: 'pointer', fontSize: 13 }}
                onClick={() => { dispatch({ type: ACTIONS.SEED_ALL, payload: { problems: createSeededProblems(SEED_DATA), patterns: createSeededPatterns(PATTERN_DATA) } }); setShowSeedConfirm(false); }}
              >
                Yes, load it
              </button>
              <button
                className="rounded-lg px-3 py-1.5"
                style={{ background: T.bg, color: T.muted, border: `1px solid ${T.elevated}`, cursor: 'pointer', fontSize: 13 }}
                onClick={() => setShowSeedConfirm(false)}
              >
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <button
            className="rounded-lg px-4 py-2 w-fit"
            style={{ background: `${T.blue}20`, color: T.blue, border: `1px solid ${T.blue}40`, cursor: 'pointer', fontSize: 14 }}
            onClick={handleSeedAll}
          >
            Load Top Interview 150
          </button>
        )}
      </SectionCard>

      {/* Export / Import */}
      <SectionCard title="Export / Import">
        <div className="flex gap-3 flex-wrap">
          <button
            className="rounded-lg px-4 py-2 flex items-center gap-2"
            style={{ background: `${T.green}20`, color: T.green, border: `1px solid ${T.green}40`, cursor: 'pointer', fontSize: 14 }}
            onClick={handleExport}
          >
            Export JSON
          </button>
          <button
            className="rounded-lg px-4 py-2 flex items-center gap-2"
            style={{ background: `${T.blue}20`, color: T.blue, border: `1px solid ${T.blue}40`, cursor: 'pointer', fontSize: 14 }}
            onClick={() => fileInputRef.current?.click()}
          >
            Import JSON
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json"
            style={{ display: 'none' }}
            onChange={handleImport}
          />
        </div>
        {importError && (
          <div
            className="rounded-lg p-3 flex items-center gap-2"
            style={{ background: `${T.pink}15`, color: T.pink, fontSize: 13 }}
          >
            <AlertTriangle size={14} /> {importError}
          </div>
        )}
      </SectionCard>

      {/* Reset */}
      <SectionCard title="Danger Zone">
        {!showResetConfirm1 && (
          <button
            className="rounded-lg px-4 py-2 w-fit"
            style={{ background: `${T.pink}15`, color: T.pink, border: `1px solid ${T.pink}40`, cursor: 'pointer', fontSize: 14 }}
            onClick={() => setShowResetConfirm1(true)}
          >
            Reset All Data
          </button>
        )}
        {showResetConfirm1 && !showResetConfirm2 && (
          <div className="flex flex-col gap-2">
            <div style={{ color: T.yellow, fontSize: 13 }}>This will erase ALL progress. Are you really sure?</div>
            <div className="flex gap-2">
              <button
                className="rounded-lg px-3 py-1.5"
                style={{ background: `${T.pink}20`, color: T.pink, border: 'none', cursor: 'pointer', fontSize: 13 }}
                onClick={() => setShowResetConfirm2(true)}
              >
                Yes, I'm sure
              </button>
              <button
                className="rounded-lg px-3 py-1.5"
                style={{ background: T.bg, color: T.muted, border: `1px solid ${T.elevated}`, cursor: 'pointer', fontSize: 13 }}
                onClick={() => setShowResetConfirm1(false)}
              >
                Cancel
              </button>
            </div>
          </div>
        )}
        {showResetConfirm2 && (
          <div className="flex flex-col gap-2">
            <div style={{ color: T.pink, fontSize: 13, fontWeight: 600 }}>Final confirmation — all data will be lost.</div>
            <div className="flex gap-2">
              <button
                className="rounded-lg px-3 py-1.5"
                style={{ background: T.pink, color: '#fff', border: 'none', cursor: 'pointer', fontSize: 13 }}
                onClick={() => { dispatch({ type: ACTIONS.RESET_ALL }); setShowResetConfirm1(false); setShowResetConfirm2(false); }}
              >
                RESET EVERYTHING
              </button>
              <button
                className="rounded-lg px-3 py-1.5"
                style={{ background: T.bg, color: T.muted, border: `1px solid ${T.elevated}`, cursor: 'pointer', fontSize: 13 }}
                onClick={() => { setShowResetConfirm1(false); setShowResetConfirm2(false); }}
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </SectionCard>
    </div>
  );
}

// ─── App (Root — Default Export) ──────────────────────────────────────────────
export default function App() {
  const [state, dispatch] = useReducer(reducer, initialState);
  const {
    problems,
    patterns,
    settings,
    activeTab,
    selectedProblemId,
    loading,
    storageWarning,
  } = state;

  // Load on mount
  useEffect(() => {
    Promise.all([
      loadFromStorage(STORAGE_KEYS.problems, []),
      loadFromStorage(STORAGE_KEYS.patterns, []),
      loadFromStorage(STORAGE_KEYS.settings, { dailyBudget: 5, interviewDate: null }),
    ]).then(([storedProblems, storedPatterns, storedSettings]) => {
      dispatch({
        type: ACTIONS.INIT_DATA,
        payload: {
          problems: storedProblems.length > 0 ? storedProblems : createSeededProblems(SEED_DATA),
          patterns: storedPatterns.length > 0 ? storedPatterns : createSeededPatterns(PATTERN_DATA),
          settings: storedSettings || {},
        },
      });
    }).catch(() => {
      dispatch({
        type: ACTIONS.INIT_DATA,
        payload: {
          problems: createSeededProblems(SEED_DATA),
          patterns: createSeededPatterns(PATTERN_DATA),
          settings: {},
        },
      });
    });
  }, []);

  // Debounced save
  const saveAll = useCallback(
    _.debounce(async (probs, pats, setts) => {
      const results = await Promise.all([
        saveToStorage(STORAGE_KEYS.problems, probs),
        saveToStorage(STORAGE_KEYS.patterns, pats),
        saveToStorage(STORAGE_KEYS.settings, setts),
      ]);
      if (results.some(r => !r)) dispatch({ type: ACTIONS.SET_STORAGE_WARNING, payload: true });
    }, 300),
    []
  );

  useEffect(() => {
    if (!loading) {
      saveAll(problems, patterns, settings);
    }
  }, [problems, patterns, settings, loading]);

  // Selected problem
  const selectedProblem = useMemo(
    () => (selectedProblemId ? problems.find(p => p.id === selectedProblemId) || null : null),
    [selectedProblemId, problems]
  );

  const handleTabChange = useCallback((tabId) => {
    dispatch({ type: ACTIONS.SET_TAB, payload: tabId });
  }, []);

  const todayCount = useMemo(() => {
    const rates = SREngine.getPatternSuccessRates(problems);
    return SREngine.getTodayQueue(problems, rates, settings.dailyBudget).length;
  }, [problems, settings]);

  return (
    <>
      {/* Font import */}
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500;600;700&display=swap');
        * { box-sizing: border-box; }
        body {
          margin: 0;
          font-family: 'Inter', 'SF Pro Display', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
          background: ${T.bg};
          color: ${T.text};
          min-height: 100vh;
        }
        ::-webkit-scrollbar { width: 6px; height: 6px; }
        ::-webkit-scrollbar-track { background: transparent; }
        ::-webkit-scrollbar-thumb { background: ${T.elevated}; border-radius: 3px; }
        ::-webkit-scrollbar-thumb:hover { background: ${T.muted}; }
        button:focus-visible { outline: 2px solid ${T.blue}; outline-offset: 2px; }
        a:focus-visible { outline: 2px solid ${T.blue}; outline-offset: 2px; }
        input:focus, textarea:focus, select:focus { border-color: ${T.blue} !important; }
      `}</style>

      {/* Storage warning toast */}
      {storageWarning && (
        <div
          className="fixed top-4 right-4 z-50 flex items-center gap-3 rounded-xl px-4 py-3 shadow-lg"
          style={{ background: `${T.pink}ee`, color: '#fff', fontSize: 13, maxWidth: 320 }}
        >
          <AlertTriangle size={16} />
          <span>Storage error — progress may not be saved.</span>
          <button
            style={{ background: 'transparent', border: 'none', color: '#fff', cursor: 'pointer', marginLeft: 'auto' }}
            onClick={() => dispatch({ type: ACTIONS.SET_STORAGE_WARNING, payload: false })}
          >
            <X size={14} />
          </button>
        </div>
      )}

      <div className="flex flex-col min-h-screen" style={{ background: T.bg }}>
        {/* Tab Navigation */}
        <nav
          className="flex items-center gap-1 px-4 py-2 sticky top-0 z-40"
          style={{ background: `${T.surface}ee`, borderBottom: `1px solid ${T.elevated}`, backdropFilter: 'blur(12px)' }}
        >
          {/* Logo */}
          <div className="flex items-center gap-2 mr-4">
            <RotateCcw size={18} color={T.blue} />
            <span style={{ color: T.text, fontWeight: 700, fontSize: 15, letterSpacing: '-0.3px' }}>
              Revision Planner
            </span>
          </div>

          {/* Tabs */}
          <div className="flex items-center gap-1 flex-1">
            {TABS.map(tab => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              const isTodayTab = tab.id === 'today';
              return (
                <button
                  key={tab.id}
                  className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 relative"
                  style={{
                    background: isActive ? `${T.blue}20` : 'transparent',
                    color: isActive ? T.blue : T.muted,
                    border: 'none',
                    cursor: 'pointer',
                    fontSize: 13,
                    fontWeight: isActive ? 600 : 400,
                    transition: 'all 0.15s',
                    whiteSpace: 'nowrap',
                  }}
                  onClick={() => handleTabChange(tab.id)}
                >
                  <Icon size={14} />
                  {tab.label}
                  {isTodayTab && todayCount > 0 && (
                    <span
                      className="rounded-full flex items-center justify-center"
                      style={{
                        background: T.blue,
                        color: '#fff',
                        fontSize: 10,
                        fontWeight: 700,
                        minWidth: 16,
                        height: 16,
                        padding: '0 4px',
                      }}
                    >
                      {todayCount}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Theme Toggle */}
          <button
            className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 ml-2"
            style={{
              background: T.bg,
              color: T.muted,
              border: `1px solid ${T.elevated}`,
              cursor: 'pointer',
              fontSize: 13,
            }}
            onClick={() => dispatch({ type: ACTIONS.TOGGLE_THEME })}
            title={`Switch to ${settings.theme === 'dark' ? 'light' : 'dark'} mode`}
          >
            {settings.theme === 'dark' ? <Eye size={14} /> : <EyeOff size={14} />}
            {settings.theme === 'dark' ? 'Light' : 'Dark'}
          </button>
        </nav>

        {/* Main Content */}
        <main className="flex-1 overflow-y-auto">
          {loading ? (
            <div className="flex items-center justify-center" style={{ minHeight: '60vh' }}>
              <div className="flex flex-col items-center gap-4">
                <RotateCcw
                  size={32}
                  color={T.blue}
                  style={{ animation: 'spin 1s linear infinite' }}
                />
                <span style={{ color: T.muted, fontSize: 14 }}>Loading your data…</span>
              </div>
              <style>{`@keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }`}</style>
            </div>
          ) : (
            <>
              {activeTab === 'dashboard' && (
                <Dashboard
                  problems={problems}
                  patterns={patterns}
                  settings={settings}
                  dispatch={dispatch}
                  onTabChange={handleTabChange}
                />
              )}
              {activeTab === 'problems' && (
                <div className="p-6 max-w-6xl mx-auto w-full">
                  <ProblemTable problems={problems} patterns={patterns} dispatch={dispatch} onSelectProblem={(id) => dispatch({ type: ACTIONS.SELECT_PROBLEM, payload: id })} />
                </div>
              )}
              {activeTab === 'today' && (
                <TodayQueue problems={problems} patterns={patterns} settings={settings} dispatch={dispatch} />
              )}
              {activeTab === 'patterns' && (
                <PatternLibrary problems={problems} patterns={patterns} dispatch={dispatch} />
              )}
              {activeTab === 'mock' && (
                <MockInterview
                  problems={problems}
                  patterns={patterns}
                  settings={settings}
                  dispatch={dispatch}
                />
              )}
              {activeTab === 'settings' && (
                <ImportExport
                  problems={problems}
                  patterns={patterns}
                  settings={settings}
                  dispatch={dispatch}
                />
              )}
            </>
          )}
        </main>

        {/* Quick Log FAB */}
        {!loading && (
          <QuickLogFAB problems={problems} dispatch={dispatch} />
        )}
      </div>

      {/* Problem Detail Slide-out */}
      {selectedProblem && (
        <ProblemDetail
          problem={selectedProblem}
          patterns={patterns}
          dispatch={dispatch}
          onClose={() => dispatch({ type: ACTIONS.SELECT_PROBLEM, payload: null })}
        />
      )}
    </>
  );
}
