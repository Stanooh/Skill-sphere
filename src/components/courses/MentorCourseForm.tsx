'use client';

import { useRef, useState, type FormEvent } from 'react';
import { useToast } from '@/context/ToastContext';
import { Button } from '@/components/ui/Button';
import { Input, Select, Textarea } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { saveMentorCourse, type MentorCourseInput } from '@/services/courseService';
import type { CourseDeliveryMethod, CoursePricingType, MentorCourse } from '@/types';

interface MentorCourseFormProps {
  mentorId: string;
  course: MentorCourse | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}

export function MentorCourseForm({ mentorId, course, onClose, onSaved }: MentorCourseFormProps) {
  const { show } = useToast();
  const [title, setTitle] = useState(course?.title ?? '');
  const [description, setDescription] = useState(course?.description ?? '');
  const [category, setCategory] = useState(course?.category ?? '');
  const [skills, setSkills] = useState(course?.skills.join(', ') ?? '');
  const [priceAmount, setPriceAmount] = useState(course?.priceAmount.toString() ?? '');
  const [pricingType, setPricingType] = useState<CoursePricingType>(course?.pricingType ?? 'fixed');
  const [duration, setDuration] = useState(course?.duration ?? '');
  const [deliveryMethod, setDeliveryMethod] = useState<CourseDeliveryMethod>(course?.deliveryMethod ?? 'online');
  const [coverImage, setCoverImage] = useState(course?.coverImage ?? '');
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (savingRef.current) return;

    const coverUrl = coverImage.trim();
    if (coverUrl) {
      try {
        if (coverUrl.startsWith('//')) throw new Error();
        if (!coverUrl.startsWith('/')) {
          const parsed = new URL(coverUrl);
          if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error();
        }
      } catch {
        show('Enter a valid HTTP(S) URL or a site-local path beginning with /.', 'error');
        return;
      }
    }

    const input: MentorCourseInput = {
      title,
      description,
      category,
      skills: skills.split(',').map((skill) => skill.trim()).filter(Boolean),
      priceAmount: Number(priceAmount),
      pricingType,
      duration,
      deliveryMethod,
      coverImage: coverUrl || undefined,
    };

    savingRef.current = true;
    setSaving(true);
    try {
      await saveMentorCourse(mentorId, input, course?.id, course?.isPublished ?? false);
      show(course ? 'Course updated.' : 'Course created.', 'success');
      await onSaved();
    } catch (error) {
      show(error instanceof Error ? error.message : 'Could not save this course.', 'error');
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  return (
    <Modal open onClose={onClose} title={course ? 'Edit course' : 'Create a course'} size="lg">
      <form className="space-y-4" onSubmit={(event) => void submit(event)}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Input
            label="Course title"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="e.g. Modern web development"
            maxLength={120}
            required
          />
          <Input
            label="Category or subject"
            value={category}
            onChange={(event) => setCategory(event.target.value)}
            placeholder="e.g. Software development"
            maxLength={80}
            required
          />
        </div>
        <Textarea
          label="Course description"
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          placeholder="Describe what learners will study and achieve."
          rows={4}
          maxLength={5000}
          required
        />
        <Input
          label="Skills covered"
          hint="Separate skills with commas."
          value={skills}
          onChange={(event) => setSkills(event.target.value)}
          placeholder="JavaScript, React, APIs"
          required
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <Input
            label="Price (KES)"
            type="number"
            min="0.01"
            max="9999999999.99"
            step="0.01"
            value={priceAmount}
            onChange={(event) => setPriceAmount(event.target.value)}
            required
          />
          <Select
            label="Pricing type"
            value={pricingType}
            onChange={(event) => setPricingType(event.target.value === 'hourly' ? 'hourly' : 'fixed')}
          >
            <option value="fixed">Fixed price</option>
            <option value="hourly">Hourly rate</option>
          </Select>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Input
            label="Estimated duration"
            value={duration}
            onChange={(event) => setDuration(event.target.value)}
            placeholder="e.g. 8 weeks or Flexible"
            maxLength={80}
            required
          />
          <Select
            label="Delivery method"
            value={deliveryMethod}
            onChange={(event) => {
              const value = event.target.value;
              setDeliveryMethod(value === 'in_person' || value === 'hybrid' ? value : 'online');
            }}
          >
            <option value="online">Online</option>
            <option value="in_person">In person</option>
            <option value="hybrid">Hybrid</option>
          </Select>
        </div>
        <Input
          label="Course cover image (optional)"
          type="text"
          inputMode="url"
          value={coverImage}
          onChange={(event) => setCoverImage(event.target.value)}
          placeholder="https://example.com/course-image.jpg"
          maxLength={2048}
        />
        <p className="text-xs leading-5 text-ink-400">
          Courses are shown publicly only while your mentor profile is published and eligible for discovery.
        </p>
        <div className="flex flex-col-reverse gap-2 border-t border-ink-100 pt-4 sm:flex-row sm:justify-end">
          <Button type="button" variant="secondary" disabled={saving} onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={saving}>
            {saving ? 'Saving…' : course ? 'Save changes' : 'Create course'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
