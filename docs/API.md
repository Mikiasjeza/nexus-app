# API Documentation

This document describes the API structure for Nexus.

## Base URL

```
Development: http://localhost:3000/api
Production: https://your-domain.com/api
```

## Authentication

Most endpoints require authentication. Include authentication token in headers:

```
Authorization: Bearer <token>
```

## Endpoints

### Health Check

#### GET /api/health

Check application health status.

**Response:**

```json
{
  "status": "ok",
  "timestamp": "2024-01-10T12:00:00.000Z",
  "uptime": 3600,
  "environment": "production",
  "version": "1.0.0"
}
```

### Version

#### GET /api/version

Get application version information.

**Response:**

```json
{
  "version": "1.0.0",
  "build": "2024-01-10T12:00:00.000Z",
  "environment": "production"
}
```

## Skills API

### GET /api/skills

Get all skills for the authenticated user.

**Response:**

```json
[
  {
    "id": "1",
    "name": "React Development",
    "level": "advanced",
    "category": "Technical Skills",
    "progress": 85,
    "verified": true,
    "publicId": "0123456789ab",
    "verifiedAt": "2024-01-09T00:00:00.000Z",
    "employerViews": 2,
    "createdAt": "2024-01-01T00:00:00.000Z",
    "updatedAt": "2024-01-10T00:00:00.000Z"
  }
]
```

`publicId` is the id of the skill's public page, `/v/{publicId}`. The page exists only while the skill is verified, public and published and the passport is public. `employerViews` counts the different employers who opened that page.

### POST /api/skills

Create a new skill.

**Request Body:**

```json
{
  "name": "TypeScript",
  "level": "intermediate",
  "category": "Technical Skills",
  "progress": 60,
  "description": "TypeScript development skills",
  "tags": ["programming", "typescript"]
}
```

### PUT /api/skills/:id

Update a skill.

**Request Body:**

```json
{
  "progress": 70,
  "level": "advanced"
}
```

### DELETE /api/skills/:id

Delete a skill.

## Public verified-skill pages

### GET /v/:publicId

Server-rendered page for a verified skill: the holder's name, the skill, its level, the verified date and the date it stops counting (12 months later). Evidence and the AI's reasoning are not shown to the public. Answers "not found" unless the skill is verified, public and published and the holder's passport is public. Not indexed by search engines (`noindex`).

A signed-in member of an employer account (gate: `companyCan(companyId, 'evidence_view')`) also sees the AI confidence score, the AI's reasoning, the answered follow-up questions and the stored evidence, but only when the holder is discoverable by employers (rule 5 of docs/PRIVACY_AUDIT.md). Uploaded files open through signed links that expire after 10 minutes; the bucket address is never shown.

### GET /v/:publicId/badge.png

The downloadable 600×600 badge. 404 when there is no page.

### GET /v/:publicId/opengraph-image

The 1200×630 link-preview card (name and skill only).

### POST /api/v/:publicId/view

Public. Counts one view of the page and always answers `204`. Stores the skill, the viewing company when the viewer is signed in as an employer, and the date; no IP address. The holder gets at most one bell notification per company per day. Limited to 10 counted views per address per hour.

## Follow-up questions

After a check that passes, the AI writes 1 or 2 short questions about the evidence. `POST /api/ai/analyze` then returns `data.followUp` (`status: "pending"`, `questions`, `expiresAt`), and the skill shows as verified only once the answers are graded as consistent with the evidence (score 0.6 or above), within 7 days. `GET /api/ai/analyze` includes `followUp` on each check. The daily cron closes unanswered questions after 7 days, and a new check closes any still waiting for that skill.

### GET /api/ai/analyze/:analysisId/follow-up

The questions and their state, for the person who ran the check. 404 otherwise.

### POST /api/ai/analyze/:analysisId/follow-up

Body: `{ "answers": [{ "id": "q1", "answer": "..." }] }`, one non-empty answer (up to 2,000 characters) per question. Grades the answers with one more AI call (not counted as a new check) and returns `{ followUp, verified, verifiedChanged }`. A pass makes the skill verified with a new verified date; a fail leaves it, or makes it, not verified. `400` for missing answers, `404` for someone else's check, `409` when the questions are already answered or closed, `429` after 5 attempts a minute, `502` when the AI call fails (the questions stay open).

## Authentication API

### POST /api/auth/login

Login with email and password.

**Request Body:**

```json
{
  "email": "user@example.com",
  "password": "password123"
}
```

### POST /api/auth/register

Register a new user.

**Request Body:**

```json
{
  "email": "user@example.com",
  "password": "password123",
  "name": "John Doe"
}
```

### POST /api/auth/logout

Logout current session.

### POST /api/auth/forgot-password

Request password reset.

**Request Body:**

```json
{
  "email": "user@example.com"
}
```

### POST /api/auth/reset-password

Reset password with token.

**Request Body:**

```json
{
  "token": "reset-token",
  "newPassword": "newpassword123"
}
```

## Error Responses

All errors follow this format:

```json
{
  "error": {
    "message": "Error message",
    "code": "ERROR_CODE",
    "statusCode": 400
  }
}
```

### Status Codes

- `200` - Success
- `201` - Created
- `400` - Bad Request
- `401` - Unauthorized
- `403` - Forbidden
- `404` - Not Found
- `500` - Internal Server Error

## Rate Limiting

API endpoints are rate limited to prevent abuse:

- Authentication endpoints: 5 requests per minute
- Other endpoints: 100 requests per minute

Rate limit headers:

```
X-RateLimit-Limit: 100
X-RateLimit-Remaining: 95
X-RateLimit-Reset: 1609459200
```

## Pagination

List endpoints support pagination:

```
GET /api/skills?page=1&limit=20
```

**Response:**

```json
{
  "data": [...],
  "pagination": {
    "page": 1,
    "limit": 20,
    "total": 100,
    "totalPages": 5
  }
}
```

## Filtering and Sorting

List endpoints support filtering and sorting:

```
GET /api/skills?category=Technical%20Skills&level=advanced&sort=progress&order=desc
```

## Webhooks

Webhooks can be configured to receive events:

- `skill.created`
- `skill.updated`
- `skill.deleted`
- `user.registered`
- `verification.completed`

---

_Note: This is a mock API structure. When the backend is implemented, these endpoints will be available._
