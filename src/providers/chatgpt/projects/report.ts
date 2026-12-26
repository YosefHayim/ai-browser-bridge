// Builds an empty project report, and describes a report as printed lines.

import type {
  ChatProject,
  ProjectReport,
} from "@/providers/chatgpt/projects/action.ts";

export function describeProjectReport(report: ProjectReport): string {
  const isPlainList =
    report.matches.length == 0 &&
    report.skipped.length == 0 &&
    report.moved.length == 0 &&
    report.notice == null;

  let reportLines = "";

  if (isPlainList) {
    for (const project of report.projects) {
      reportLines += `${project.name}\n`;
    }

    return reportLines;
  }

  for (const chatFiling of report.matches) {
    reportLines += `${chatFiling.title} -> ${chatFiling.projectName}\n`;
  }

  let looseCount = 0;

  for (const skip of report.skipped) {
    if (skip.reason == "no project name in the title") {
      looseCount += 1;
      continue;
    }

    reportLines += `skip ${skip.title}: ${skip.reason}\n`;
  }

  if (looseCount == 1) {
    reportLines += "1 chat stays loose.\n";
  }

  const hasSeveralLooseChats = looseCount > 1;

  if (hasSeveralLooseChats) {
    reportLines += `${looseCount} chats stay loose.\n`;
  }

  for (const chatFiling of report.moved) {
    reportLines += `moved ${chatFiling.title} -> ${chatFiling.projectName}\n`;
  }

  if (report.notice != null) {
    reportLines += `${report.notice}\n`;
  }

  const isReportBlank = reportLines.length == 0;

  if (isReportBlank) {
    return "No loose chats to file.\n";
  }

  return reportLines;
}

export function createEmptyProjectReport(
  projects: ChatProject[] = [],
  notice?: string,
): ProjectReport {
  const projectReport: ProjectReport = {
    projects,
    matches: [],
    skipped: [],
    moved: [],
  };

  if (notice != null) {
    projectReport.notice = notice;
  }

  return projectReport;
}
