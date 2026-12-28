import React from 'react';
import { LoadState } from '../components/common/LoadState';
import { useDictionary } from '../context/DictionaryContext';
import { usePageTitle } from '../utils/usePageTitle';

const SchoolsPage: React.FC = () => {
  usePageTitle('Deaf schools in Ghana');
  const { schools, isLoading, error } = useDictionary();
  if (isLoading || error) return <LoadState />;

  return (
    <div className="wrap">
      <div className="page-head">
        <h1>Deaf schools in Ghana</h1>
        <div className="prose lede">
          <p>
            Dr Andrew Foster, a deaf graduate of Gallaudet University, opened Ghana’s first school
            for deaf children at Mampong-Akuapem in 1957. The language taught there grew into
            Ghanaian Sign Language.
          </p>
          <p>
            These are the {schools.length} schools listed in the dictionary. The Special Education
            Division of the Ghana Education Service oversees them.
          </p>
        </div>
      </div>
      <ul className="schools" style={{ paddingBottom: 80 }}>
        {schools.map((school) => (
          <li key={school.id} className="card">
            <h2 style={{ fontSize: 21 }}>{school.name}</h2>
            <p>
              <strong>{school.location}</strong>
              <br />
              {school.region}
              <br />
              {school.type}
            </p>
            <p className="quiet">{school.details}</p>
          </li>
        ))}
      </ul>
    </div>
  );
};

export default SchoolsPage;
