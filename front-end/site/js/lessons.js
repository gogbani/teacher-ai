/* The server supplies the list of selectable grades and a single locked curriculum. */
(function () {
  'use strict';
  var grades = [], pendingGrades, pendingTree;
  var pendingSubjects = new Map();
  async function read(path) {
    var controller = new AbortController();
    var timeout = setTimeout(function () { controller.abort(); }, 12000);
    try {
      var response = await fetch('/api/curriculum' + path, {signal: controller.signal, credentials: 'same-origin'});
      if (!response.ok) return null;
      var data = await response.json();
      return data && data.ok ? data : null;
    } catch (_) { return null; }
    finally { clearTimeout(timeout); }
  }
  function loadClasses() {
    if (grades.length) return Promise.resolve(grades);
    if (!pendingGrades) pendingGrades = read('/classes').then(function (data) {
      pendingGrades = null;
      grades = data && Array.isArray(data.classes) ? data.classes : [];
      return grades;
    });
    return pendingGrades;
  }
  function loadCurriculum() {
    if (!pendingTree) pendingTree = read('').then(function (data) {
      pendingTree = null;
      if (!data || !data.locked || !Array.isArray(data.stages)) return null;
      var stage = data.stages.find(function (s) { return s.stage === data.locked.stage; });
      var grade = stage && stage.classes.find(function (c) { return c.className === data.locked.className; });
      if (!grade || !grade.subjects || !grade.subjects.length) return null;
      return {stages:[{stage:stage.stage, classes:[grade]}], locked:data.locked};
    });
    return pendingTree;
  }
  window.LysnaLessons = {
    loadClasses: loadClasses,
    gradeById: function (id) { return grades.find(function (g) { return g.id === id; }); },
    loadCurriculum: loadCurriculum,
    loadSubject: function (path) {
      if (!pendingSubjects.has(path)) {
        var pending = read('/subject?path=' + encodeURIComponent(path)).then(function (data) {
          return data && data.subjectPath === path && Array.isArray(data.lessons) && data.lessons.length ? data : null;
        }).finally(function () { pendingSubjects.delete(path); });
        pendingSubjects.set(path, pending);
      }
      return pendingSubjects.get(path);
    }
  };
})();
