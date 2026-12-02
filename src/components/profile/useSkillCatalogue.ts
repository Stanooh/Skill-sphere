'use client';

import { useEffect, useState } from 'react';
import { useToast } from '@/context/ToastContext';
import { fetchSkillCatalogue } from '@/services/skillService';
import type { Skill } from '@/types';

export function useSkillCatalogue() {
  const [skills, setSkills] = useState<Skill[]>([]);
  const { show } = useToast();
  useEffect(() => {
    let active = true;
    fetchSkillCatalogue().then((rows) => { if (active) setSkills(rows); })
      .catch(() => { if (active) show('Could not load the skills catalogue.', 'error'); });
    return () => { active = false; };
  }, [show]);
  return skills;
}
