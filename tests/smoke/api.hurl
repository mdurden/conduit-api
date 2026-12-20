# Smoke suite for the Conduit API.
#
# One end-to-end user journey through the API and PostgreSQL (every write and
# read) and the cached tag list. It is the blocking gate in CI (against a
# local API) and after every dev deployment (against the real environment),
# so it must stay fast, avoid depending on pre-existing data, and clean up
# after itself.
#
# Run:  hurl --test --variable host=http://localhost:3000 --variable uid=$(date +%s) tests/smoke/api.hurl
#
# The full RealWorld spec suite also runs in CI, as an informational report.

# --- reachability -----------------------------------------------------------
# /version is routed to the API by the load balancer (unlike /healthz, which
# the ALB would send to the web tier).
GET {{host}}/version
HTTP 200
[Asserts]
jsonpath "$.version" isString

# --- auth -------------------------------------------------------------------
POST {{host}}/api/users
{
  "user": {
    "username": "smoke_{{uid}}",
    "email": "smoke_{{uid}}@example.com",
    "password": "smoke-password-{{uid}}"
  }
}
HTTP 201
[Asserts]
jsonpath "$.user.username" == "smoke_{{uid}}"
jsonpath "$.user.token" isString

POST {{host}}/api/users/login
{
  "user": {
    "email": "smoke_{{uid}}@example.com",
    "password": "smoke-password-{{uid}}"
  }
}
HTTP 200
[Captures]
token: jsonpath "$.user.token"

GET {{host}}/api/user
Authorization: Token {{token}}
HTTP 200
[Asserts]
jsonpath "$.user.email" == "smoke_{{uid}}@example.com"

GET {{host}}/api/user
HTTP 401

# --- tags (served from the cache tier) --------------------------------------
GET {{host}}/api/tags
HTTP 200
[Asserts]
jsonpath "$.tags" isList

# --- articles ---------------------------------------------------------------
POST {{host}}/api/articles
Authorization: Token {{token}}
{
  "article": {
    "title": "Smoke {{uid}}",
    "description": "Smoke test article",
    "body": "Created by the smoke suite.",
    "tagList": ["smoke{{uid}}"]
  }
}
HTTP 201
[Captures]
slug: jsonpath "$.article.slug"
[Asserts]
jsonpath "$.article.title" == "Smoke {{uid}}"
jsonpath "$.article.tagList" contains "smoke{{uid}}"

# Anonymous readers see content created through the API.
GET {{host}}/api/articles/{{slug}}
HTTP 200
[Asserts]
jsonpath "$.article.author.username" == "smoke_{{uid}}"

GET {{host}}/api/articles?author=smoke_{{uid}}
HTTP 200
[Asserts]
jsonpath "$.articlesCount" == 1
jsonpath "$.articles[0].slug" == "{{slug}}"

# /api/tags lists only the 10 most used tags, so filter by the new tag instead.
GET {{host}}/api/articles?tag=smoke{{uid}}
HTTP 200
[Asserts]
jsonpath "$.articlesCount" == 1

# --- comments and favorites -------------------------------------------------
POST {{host}}/api/articles/{{slug}}/comments
Authorization: Token {{token}}
{
  "comment": { "body": "Smoke comment {{uid}}" }
}
HTTP 200
[Asserts]
jsonpath "$.comment.body" == "Smoke comment {{uid}}"

GET {{host}}/api/articles/{{slug}}/comments
HTTP 200
[Asserts]
jsonpath "$.comments" count == 1

POST {{host}}/api/articles/{{slug}}/favorite
Authorization: Token {{token}}
HTTP 200
[Asserts]
jsonpath "$.article.favorited" == true
jsonpath "$.article.favoritesCount" == 1

# --- cleanup ----------------------------------------------------------------
DELETE {{host}}/api/articles/{{slug}}
Authorization: Token {{token}}
HTTP 204

GET {{host}}/api/articles/{{slug}}
HTTP 404
