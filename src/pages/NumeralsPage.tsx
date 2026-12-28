import React from 'react';
import { Link } from 'react-router-dom';
import { handSize, handSrc } from '../components/common/Fingerspell';
import { usePageTitle } from '../utils/usePageTitle';

const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => String(from + i));

const GROUPS = [
  { id: 'to-10', title: '0 to 10', numbers: range(0, 10) },
  { id: 'to-19', title: '11 to 19', numbers: range(11, 19) },
  { id: 'to-29', title: '20 to 29', numbers: range(20, 29) },
  {
    id: 'tens',
    title: 'Tens, hundred, thousand',
    numbers: ['30', '40', '50', '60', '70', '80', '90', '100', '1000'],
  },
];

const NumeralsPage: React.FC = () => {
  usePageTitle('Numbers');
  return (
    <div className="wrap">
      <div className="page-head">
        <h1>Numbers</h1>
        <p className="lede">
          Arrows show how the hand moves. A faded hand shows the other position in the movement.
        </p>
        <nav className="topic-index" aria-label="Jump to" style={{ marginTop: 20 }}>
          {GROUPS.map((group) => (
            <a key={group.id} href={`#${group.id}`}>
              {group.title}
            </a>
          ))}
        </nav>
      </div>
      {GROUPS.map((group) => (
        <section key={group.id} id={group.id} style={{ paddingBottom: 64 }}>
          <h2 style={{ marginBottom: 20 }}>{group.title}</h2>
          <ul className="hand-cards">
            {group.numbers.map((n) => {
              const [width, height] = handSize(n);
              const label = Number(n).toLocaleString('en-GH');
              return (
                <li key={n} className="hand-card">
                  <div className="hand-box">
                    <img
                      src={handSrc(n)}
                      alt={`How to sign ${label}`}
                      width={width}
                      height={height}
                      loading="lazy"
                    />
                  </div>
                  <h3 data-long={label.length > 2 || undefined}>{label}</h3>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      <p className="lede" style={{ paddingBottom: 80 }}>
        <Link className="link" to="/translate?text=3%20school">
          Watch a number signed in a sentence
        </Link>
      </p>
    </div>
  );
};

export default NumeralsPage;
