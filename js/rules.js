// University rules as plain data. The calculator (engine.js) knows nothing about
// Inha: to support another university, add another object with the same fields.

export const GRADE_POINTS = {
  "A+": 4.5, "A0": 4.0, "B+": 3.5, "B0": 3.0,
  "C+": 2.5, "C0": 2.0, "D+": 1.5, "D0": 1.0, "F": 0,
};

// "P" gives credits but is left out of the GPA.
export const GRADES = [...Object.keys(GRADE_POINTS), "P"];

export const INHA_CIS = {
  name: "Inha University, College of International Studies",
  registerMin: 16,        // credits you need after add/drop
  earnMin: 15,            // credits you must still hold after withdrawal, and pass
  lateSemester: { semester: 7, registerMin: 12, earnMin: 9 },
  maxDrops: 1,            // withdrawing from 2 or more removes the scholarship
  maxCredits: 19,         // usual limit for one semester
  totalSemesters: 8,
  graduationCredits: 130,
  warningGpa: 1.7,
  retakeMaxGrade: "A0",   // a retaken course can't be graded higher
  cohorts: {
    "2020-2": {
      label: "After 2020-2, before 2024-2",
      tiers: [
        { gpa: 4.3, share: 1 },
        { gpa: 4.0, share: 1 / 2 },
        { gpa: 3.5, share: 1 / 3 },
        { gpa: 3.0, share: 1 / 4 },
      ],
    },
    "2024-2": {
      label: "2024-2 or later",
      tiers: [
        { gpa: 4.5, share: 1 },
        { gpa: 4.3, share: 3 / 4 },
        { gpa: 4.0, share: 1 / 2 },
        { gpa: 3.5, share: 1 / 4 },
      ],
    },
    "before": {
      label: "Before 2020-2",
      tiers: [
        { gpa: 4.2, share: 1 },
        { gpa: 3.75, share: 2 / 3 },
        { gpa: 3.0, share: 1 / 2 },
        { gpa: 2.75, share: 1 / 4 },
      ],
    },
  },
};
