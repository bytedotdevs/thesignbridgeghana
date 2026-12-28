import React from 'react';

/** The green line that ties a page together. It runs behind everything else. */
export const Ribbon: React.FC = () => (
  <svg className="ribbon" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
    <path
      className="wide"
      d="M104 8 C 90 4, 84 22, 72 30 S 46 44, 30 46 S 8 58, 14 72 S 40 78, 56 74 S 84 82, 104 96"
    />
    <path
      className="narrow"
      d="M106 10 C 92 24, 70 22, 48 22 S 18 34, 40 44 S 96 56, 78 68 S 20 70, 24 84 S 70 94, 106 92"
    />
  </svg>
);
