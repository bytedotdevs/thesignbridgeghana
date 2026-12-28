import React from 'react';
import { Link } from 'react-router-dom';
import { handSize, handSrc } from '../components/common/Fingerspell';
import { usePageTitle } from '../utils/usePageTitle';

const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => String(from + i));

const GROUPS = [
  { title: '0 to 10', numbers: range(0, 10) },
  { title: '11 to 19', numbers: range(11, 19) },
  { title: '20 to 29', numbers: range(20, 29) },
  {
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
      </div>
      {GROUPS.map((group) => (
        <section key={group.title} style={{ paddingBottom: 64 }}>
          <h2 style={{ marginBottom: 20 }}>{group.title}</h2>
          <ul className="grid">
            {group.numbers.map((n) => {
              const [width, height] = handSize(n);
              const label = Number(n).toLocaleString('en-GH');
              return (
                <li key={n} className="hand-tile card">
                  <div className="hand-box">
                    <img
                      src={handSrc(n)}
                      alt={`How to sign ${label}`}
                      width={width}
                      height={height}
                      loading="lazy"
                    />
                  </div>
                  <h3 className="big">{label}</h3>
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
