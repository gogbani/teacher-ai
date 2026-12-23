/* Lysna books data: Iraqi school curriculum loader backed by R2 via /api/curriculum,
   with local fallback metadata for offline rendering. */
(function () {
  'use strict';
  function n(ar, en, de) { return { ar: ar, en: en, de: de }; }

  var stages = {
    primary: ['math', 'science', 'arabic', 'english'],
    middle: ['math', 'physics', 'chemistry', 'biology', 'arabic', 'english'],
    high: ['math', 'physics', 'chemistry', 'biology', 'arabic', 'english']
  };

  var subjects = {
    math: { name: n('الرياضيات', 'Mathematics', 'Mathematik'), icon: 'math' },
    physics: { name: n('الفيزياء', 'Physics', 'Physik'), icon: 'physics' },
    chemistry: { name: n('الكيمياء', 'Chemistry', 'Chemie'), icon: 'chemistry' },
    biology: { name: n('علم الأحياء', 'Biology', 'Biologie'), icon: 'biology' },
    science: { name: n('العلوم', 'Science', 'Naturwissenschaften'), icon: 'science' },
    arabic: { name: n('اللغة العربية', 'Arabic language', 'Arabisch'), icon: 'arabic' },
    english: { name: n('اللغة الإنكليزية', 'English (English for Iraq)', 'Englisch (English for Iraq)'), icon: 'english' }
  };

  var GRADE_MAP = {
    'primary-1': { stage: 'الابتدائية', className: 'الصف الأول' },
    'primary-2': { stage: 'الابتدائية', className: 'الصف الثاني' },
    'primary-3': { stage: 'الابتدائية', className: 'الصف الثالث' },
    'primary-4': { stage: 'الابتدائية', className: 'الصف الرابع' },
    'primary-5': { stage: 'الابتدائية', className: 'الصف الخامس' },
    'primary-6': { stage: 'الابتدائية', className: 'الصف السادس' },
    'middle-1': { stage: 'المتوسطة', className: 'الصف الأول' },
    'middle-2': { stage: 'المتوسطة', className: 'الصف الثاني' },
    'middle-3': { stage: 'المتوسطة', className: 'الصف الثالث' },
    'high-4': { stage: 'الإعدادية', className: 'الرابع علمي' },
    'high-5': { stage: 'الإعدادية', className: 'الخامس علمي' },
    'high-6': { stage: 'الإعدادية', className: 'السادس علمي' }
  };

  function stageForGrade(grade) {
    if (!grade) { return ''; }
    var head = String(grade).split('-')[0];
    return head === 'primary' || head === 'middle' || head === 'high' ? head : '';
  }

  function r2TargetForGrade(grade) {
    return GRADE_MAP[grade] || null;
  }

  var curriculumPromise = null;
  var lockedSelection = null;
  function loadCurriculum() {
    if (curriculumPromise) { return curriculumPromise; }
    if (!window.LysnaApi || !window.LysnaApi.getCurriculum) {
      return Promise.resolve(null);
    }
    curriculumPromise = window.LysnaApi.getCurriculum().then(function (res) {
      if (res && res.ok && res.data && Array.isArray(res.data.stages)) {
        lockedSelection = res.data.locked || null;
        return res.data;
      }
      curriculumPromise = null;
      return null;
    }).catch(function () {
      curriculumPromise = null;
      return null;
    });
    return curriculumPromise;
  }

  /* The server's read-only locked selection, when the account has one. */
  function getLockedSelection() { return lockedSelection; }

  window.LysnaLessons = {
    stages: stages,
    subjects: subjects,
    stageForGrade: stageForGrade,
    r2TargetForGrade: r2TargetForGrade,
    loadCurriculum: loadCurriculum,
    getLockedSelection: getLockedSelection
  };
})();
