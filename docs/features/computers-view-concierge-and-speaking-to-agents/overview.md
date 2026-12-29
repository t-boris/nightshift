---
type: feature
id: computers-view-concierge-and-speaking-to-agents
title: Computers view, concierge and speaking to agents
status: done
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from Owner request, 2026-12-29
understanding:
  Problem: known
  Target Users: known
  Primary Workflow: known
  Permissions: known
  Failure Scenarios: partial
  Data Model: known
  Notifications: known
  Security: known
  Analytics: n/a
  Dependencies: known
  Acceptance Criteria: partial
schema: 1
ui_change: yes
priority: high
updated: 2026-12-29
understanding_notes:
  Problem: Владельцу нужен единый обзор работы агентов на своих компьютерах и возможность общаться с ними.
  Target Users: Владелец подключённых к NightShift компьютеров.
  Primary Workflow: На сайте уже реализованы выбор компьютера, просмотр разговоров, отправка сообщений и продолжение завершённых задач. Приложение в строке меню показывает работающих локальных агентов.
  Permissions: Консьерж по умолчанию выключен. Владелец разрешает его локально. Действия, требующие разрешения, согласуются через сайт.
  Failure Scenarios: Проект предусматривает отсутствие связи, паузу, отключение консьержа и ограничения адаптеров. Эти сценарии ещё не полностью отражены в критериях приёмки.
  Data Model: Существующая модель связывает компьютеры, задачи, попытки выполнения и историю разговоров. У консьержа отдельная рабочая папка.
  Notifications: Для вопросов и запросов разрешений используется существующий механизм уведомлений NightShift.
  Security: Доступ ограничен компьютерами владельца. Инструкция консьержа запрещает раскрывать секреты и выполнять незапрошенные изменения. Документация предупреждает о передаче прочитанных данных поставщику модели.
  Analytics: Отдельная аналитика для этой функции в исходной идее не предусмотрена.
  Dependencies: Используются существующие исполнители, адаптеры агентов, сайт и приложение macOS. ACP не поддерживает сообщения во время работы.
  Acceptance Criteria: Оба черновика содержат проверяемые критерии. Документация, реализация и существующие тесты позволяют дополнить их без новых решений владельца.
questions_left: 0
---

# Computers view, concierge and speaking to agents

## Idea

The owner cannot see what runs on their computers. A Computers view on the site lists each computer and the agents on it; each agent can be read and spoken to, also while it works. A concierge agent per computer, allowed on that computer, looks after it. The menu bar app shows the agents working now.

## Problem

## Scope

## Preview

[Open the HTML preview](preview/index.html)
