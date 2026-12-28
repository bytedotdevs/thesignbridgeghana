import React from 'react';
import { MapPin } from 'lucide-react';
import { LoadState } from '../components/common/LoadState';
import { SignPhoto } from '../components/common/SignPhoto';
import { SignTile } from '../components/dictionary/SignTile';
import { SignLink } from '../components/dictionary/SignLink';
import { useDictionary } from '../context/DictionaryContext';
import { GSLDeafSchool, GSLSearchIndexItem } from '../types/dictionary';
import { usePageTitle } from '../utils/usePageTitle';

/** The sign for each school's name, or for its town where the name has none. */
const SCHOOL_SIGNS: Record<string, string> = {
  'mampong-demonstration': 'demonstrationschoolforthedeaf',
  'bechem-school': 'bechemschoolforthedeaf',
  'cape-coast-school': 'capecoastschoolforthedeaf',
  'wa-school': 'waschoolforthedeaf',
  'savelugu-school': 'saveluguschoolforthedeaf',
  'hohoe-school': 'hohoe',
  'gbeogo-school': 'gbeogoschoolforthedeaf',
  'sekondi-school': 'sekondi-takoradi',
  'senior-high-technical-mampong': 'mampongshsforthedeaf',
};

/** School names the book teaches a sign for but does not describe. */
const OTHER_SCHOOLS = [
  'jamasischoolforthedeaf',
  'kibischoolforthedeaf',
  'koforiduaschoolforthedeaf',
  'salvationarmyschoolforthedeaf',
  'takoradischoolforthedeaf',
  'tetteh-ocloostateschoolforthedeaf',
  'voltaschoolforthedeaf',
];

const mapLink = (school: GSLDeafSchool): string =>
  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
    `${school.name}, ${school.location}, Ghana`
  )}`;

const SchoolCard: React.FC<{ school: GSLDeafSchool; sign?: GSLSearchIndexItem }> = ({
  school,
  sign,
}) => (
  <li className="school">
    {sign && <SignPhoto sign={sign} />}
    <div className="school-body">
      <h2 style={{ fontSize: 21 }}>{school.name}</h2>
      <p>
        <span className="place">{school.location}</span>, {school.region}
      </p>
      <p className="quiet">{school.details}</p>
      <p className="small">{school.type}</p>
      <div className="row">
        <a
          className="btn btn-small btn-lime"
          href={mapLink(school)}
          target="_blank"
          rel="noopener noreferrer"
        >
          <MapPin size={18} aria-hidden />
          Map
          <span className="sr-only"> of {school.name} (new tab)</span>
        </a>
        {sign && (
          <SignLink className="btn btn-small" slug={sign.slug}>
            Learn its sign
            <span className="sr-only">, {sign.word.toLowerCase()}</span>
          </SignLink>
        )}
      </div>
    </div>
  </li>
);

const SchoolsPage: React.FC = () => {
  usePageTitle('Deaf schools in Ghana');
  const { schools, getSign, isLoading, error } = useDictionary();
  if (isLoading || error) return <LoadState />;

  const others = OTHER_SCHOOLS.map(getSign).filter((s): s is GSLSearchIndexItem => Boolean(s));

  return (
    <div className="wrap">
      <div className="page-head">
        <h1>Deaf schools in Ghana</h1>
        <p className="lede">
          Dr Andrew Foster, a deaf graduate of Gallaudet University, opened the first at
          Mampong-Akuapem in 1957. Each photo shows how to sign the school’s name or its town.
        </p>
      </div>
      <ul className="schools">
        {schools.map((school) => (
          <SchoolCard key={school.id} school={school} sign={getSign(SCHOOL_SIGNS[school.id])} />
        ))}
      </ul>
      {others.length > 0 && (
        <section className="section">
          <div className="section-head">
            <h2>More school names in sign</h2>
          </div>
          <ul className="grid">
            {others.map((sign) => (
              <SignTile key={sign.id} sign={sign} />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
};

export default SchoolsPage;
