"use strict";
var __getOwnPropNames = Object.getOwnPropertyNames;
var __commonJS = (cb, mod) => function __require() {
  try {
    return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
  } catch (e) {
    throw mod = 0, e;
  }
};

// ../../alphaclaw-decode/node_modules/ajv/dist/runtime/ucs2length.js
var require_ucs2length = __commonJS({
  "../../alphaclaw-decode/node_modules/ajv/dist/runtime/ucs2length.js"(exports2) {
    "use strict";
    Object.defineProperty(exports2, "__esModule", { value: true });
    function ucs2length(str) {
      const len = str.length;
      let length = 0;
      let pos = 0;
      let value;
      while (pos < len) {
        length++;
        value = str.charCodeAt(pos++);
        if (value >= 55296 && value <= 56319 && pos < len) {
          value = str.charCodeAt(pos);
          if ((value & 64512) === 56320)
            pos++;
        }
      }
      return length;
    }
    exports2.default = ucs2length;
    ucs2length.code = 'require("ajv/dist/runtime/ucs2length").default';
  }
});

// <stdin>
module.exports = validate20;
module.exports.default = validate20;
var schema31 = { "$schema": "https://json-schema.org/draft/2020-12/schema", "title": "Daily Review report, version 1", "type": "object", "additionalProperties": false, "required": ["format", "day", "stream", "owner", "run_id", "status", "scanned", "window_from", "through_utc", "archive", "gaps", "items"], "properties": { "format": { "const": "daily-review/1" }, "day": { "type": "string", "pattern": "^\\d{4}-\\d{2}-\\d{2}$" }, "stream": { "enum": ["newsletters", "linkedin", "industry"] }, "owner": { "enum": ["walle", "remy", "edna"] }, "run_id": { "type": "string", "minLength": 1 }, "status": { "enum": ["complete", "partial", "failed", "missing", "disabled"] }, "scanned": { "type": ["integer", "null"], "minimum": 0 }, "window_from": { "type": ["string", "null"], "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?Z$" }, "through_utc": { "type": ["string", "null"], "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?Z$" }, "archive": { "type": ["string", "null"] }, "gaps": { "type": "array", "items": { "type": "string", "minLength": 1 } }, "items": { "type": "array", "items": { "type": "object", "additionalProperties": false, "required": ["id", "beat", "topic", "title", "finding", "kind", "kind_note", "verification", "counter", "why", "question", "publisher", "author", "url", "url_status", "published_utc", "published_precision", "retrieved_utc", "freshness", "sponsored", "body", "body_status", "media", "evidence", "source_ref", "prior_id"], "properties": { "id": { "type": "string", "pattern": "^(newsletters|linkedin|industry):.+" }, "beat": { "enum": ["ai_news", "thought_leadership", "workarounds", "demand_gen", null] }, "topic": { "type": ["string", "null"] }, "title": { "type": "string", "minLength": 1 }, "finding": { "type": "string", "minLength": 1 }, "kind": { "enum": ["announcement", "observed_result", "opinion", "rumor", "unclassified"] }, "kind_note": { "type": ["string", "null"] }, "verification": { "enum": ["original_opened", "secondary_only", "not_checked"] }, "counter": { "type": ["string", "null"] }, "why": { "type": ["string", "null"] }, "question": { "type": ["string", "null"] }, "publisher": { "type": "string", "minLength": 1 }, "author": { "type": ["string", "null"] }, "url": { "type": ["string", "null"], "pattern": "^https://" }, "url_status": { "enum": ["direct", "unresolved_redirect", "none"] }, "published_utc": { "type": ["string", "null"], "pattern": "^\\d{4}-\\d{2}-\\d{2}(T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?Z)?$" }, "published_precision": { "enum": ["exact", "day", "updated", "estimated", "received", "unknown"] }, "retrieved_utc": { "type": "string", "pattern": "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?Z$" }, "freshness": { "enum": ["new", "context", "unknown"] }, "sponsored": { "type": "boolean" }, "body": { "type": ["string", "null"] }, "body_status": { "enum": ["complete", "incomplete", "not_captured", "none"] }, "media": { "type": "array", "items": { "type": "object", "additionalProperties": false, "required": ["ref", "type", "alt", "limitation"], "properties": { "ref": { "type": "string", "minLength": 1 }, "type": { "type": "string", "minLength": 1 }, "alt": { "type": ["string", "null"] }, "limitation": { "type": ["string", "null"] } } } }, "evidence": { "type": "array", "items": { "type": "object", "additionalProperties": false, "required": ["publisher", "url", "published_utc", "role", "note", "opened"], "properties": { "publisher": { "type": "string", "minLength": 1 }, "url": { "type": "string", "pattern": "^https://" }, "published_utc": { "type": ["string", "null"], "pattern": "^\\d{4}-\\d{2}-\\d{2}(T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?Z)?$" }, "role": { "enum": ["supports", "counters", "context"] }, "note": { "type": ["string", "null"] }, "opened": { "type": "boolean" } } } }, "source_ref": { "type": "object", "additionalProperties": false, "required": ["owner", "store", "key"], "properties": { "owner": { "enum": ["walle", "remy", "edna"] }, "store": { "type": "string", "minLength": 1 }, "key": { "type": "string", "minLength": 1 } } }, "prior_id": { "type": ["string", "null"] } } } } } };
var func1 = Object.prototype.hasOwnProperty;
var func2 = require_ucs2length().default;
var pattern4 = new RegExp("^\\d{4}-\\d{2}-\\d{2}$", "u");
var pattern5 = new RegExp("^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?Z$", "u");
var pattern7 = new RegExp("^(newsletters|linkedin|industry):.+", "u");
var pattern8 = new RegExp("^https://", "u");
var pattern9 = new RegExp("^\\d{4}-\\d{2}-\\d{2}(T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?Z)?$", "u");
function validate20(data, { instancePath = "", parentData, parentDataProperty, rootData = data, dynamicAnchors = {} } = {}) {
  let vErrors = null;
  let errors = 0;
  const evaluated0 = validate20.evaluated;
  if (evaluated0.dynamicProps) {
    evaluated0.props = void 0;
  }
  if (evaluated0.dynamicItems) {
    evaluated0.items = void 0;
  }
  if (errors === 0) {
    if (data && typeof data == "object" && !Array.isArray(data)) {
      let missing0;
      if (data.format === void 0 && (missing0 = "format") || data.day === void 0 && (missing0 = "day") || data.stream === void 0 && (missing0 = "stream") || data.owner === void 0 && (missing0 = "owner") || data.run_id === void 0 && (missing0 = "run_id") || data.status === void 0 && (missing0 = "status") || data.scanned === void 0 && (missing0 = "scanned") || data.window_from === void 0 && (missing0 = "window_from") || data.through_utc === void 0 && (missing0 = "through_utc") || data.archive === void 0 && (missing0 = "archive") || data.gaps === void 0 && (missing0 = "gaps") || data.items === void 0 && (missing0 = "items")) {
        validate20.errors = [{ instancePath, schemaPath: "#/required", keyword: "required", params: { missingProperty: missing0 }, message: "must have required property '" + missing0 + "'" }];
        return false;
      } else {
        const _errs1 = errors;
        for (const key0 in data) {
          if (!func1.call(schema31.properties, key0)) {
            validate20.errors = [{ instancePath, schemaPath: "#/additionalProperties", keyword: "additionalProperties", params: { additionalProperty: key0 }, message: "must NOT have additional properties" }];
            return false;
            break;
          }
        }
        if (_errs1 === errors) {
          if (data.format !== void 0) {
            const _errs2 = errors;
            if ("daily-review/1" !== data.format) {
              validate20.errors = [{ instancePath: instancePath + "/format", schemaPath: "#/properties/format/const", keyword: "const", params: { allowedValue: "daily-review/1" }, message: "must be equal to constant" }];
              return false;
            }
            var valid0 = _errs2 === errors;
          } else {
            var valid0 = true;
          }
          if (valid0) {
            if (data.day !== void 0) {
              let data1 = data.day;
              const _errs3 = errors;
              if (errors === _errs3) {
                if (typeof data1 === "string") {
                  if (!pattern4.test(data1)) {
                    validate20.errors = [{ instancePath: instancePath + "/day", schemaPath: "#/properties/day/pattern", keyword: "pattern", params: { pattern: "^\\d{4}-\\d{2}-\\d{2}$" }, message: 'must match pattern "^\\d{4}-\\d{2}-\\d{2}$"' }];
                    return false;
                  }
                } else {
                  validate20.errors = [{ instancePath: instancePath + "/day", schemaPath: "#/properties/day/type", keyword: "type", params: { type: "string" }, message: "must be string" }];
                  return false;
                }
              }
              var valid0 = _errs3 === errors;
            } else {
              var valid0 = true;
            }
            if (valid0) {
              if (data.stream !== void 0) {
                let data2 = data.stream;
                const _errs5 = errors;
                if (!(data2 === "newsletters" || data2 === "linkedin" || data2 === "industry")) {
                  validate20.errors = [{ instancePath: instancePath + "/stream", schemaPath: "#/properties/stream/enum", keyword: "enum", params: { allowedValues: schema31.properties.stream.enum }, message: "must be equal to one of the allowed values" }];
                  return false;
                }
                var valid0 = _errs5 === errors;
              } else {
                var valid0 = true;
              }
              if (valid0) {
                if (data.owner !== void 0) {
                  let data3 = data.owner;
                  const _errs6 = errors;
                  if (!(data3 === "walle" || data3 === "remy" || data3 === "edna")) {
                    validate20.errors = [{ instancePath: instancePath + "/owner", schemaPath: "#/properties/owner/enum", keyword: "enum", params: { allowedValues: schema31.properties.owner.enum }, message: "must be equal to one of the allowed values" }];
                    return false;
                  }
                  var valid0 = _errs6 === errors;
                } else {
                  var valid0 = true;
                }
                if (valid0) {
                  if (data.run_id !== void 0) {
                    let data4 = data.run_id;
                    const _errs7 = errors;
                    if (errors === _errs7) {
                      if (typeof data4 === "string") {
                        if (func2(data4) < 1) {
                          validate20.errors = [{ instancePath: instancePath + "/run_id", schemaPath: "#/properties/run_id/minLength", keyword: "minLength", params: { limit: 1 }, message: "must NOT have fewer than 1 characters" }];
                          return false;
                        }
                      } else {
                        validate20.errors = [{ instancePath: instancePath + "/run_id", schemaPath: "#/properties/run_id/type", keyword: "type", params: { type: "string" }, message: "must be string" }];
                        return false;
                      }
                    }
                    var valid0 = _errs7 === errors;
                  } else {
                    var valid0 = true;
                  }
                  if (valid0) {
                    if (data.status !== void 0) {
                      let data5 = data.status;
                      const _errs9 = errors;
                      if (!(data5 === "complete" || data5 === "partial" || data5 === "failed" || data5 === "missing" || data5 === "disabled")) {
                        validate20.errors = [{ instancePath: instancePath + "/status", schemaPath: "#/properties/status/enum", keyword: "enum", params: { allowedValues: schema31.properties.status.enum }, message: "must be equal to one of the allowed values" }];
                        return false;
                      }
                      var valid0 = _errs9 === errors;
                    } else {
                      var valid0 = true;
                    }
                    if (valid0) {
                      if (data.scanned !== void 0) {
                        let data6 = data.scanned;
                        const _errs10 = errors;
                        if (!(typeof data6 == "number" && (!(data6 % 1) && !isNaN(data6)) && isFinite(data6)) && data6 !== null) {
                          validate20.errors = [{ instancePath: instancePath + "/scanned", schemaPath: "#/properties/scanned/type", keyword: "type", params: { type: schema31.properties.scanned.type }, message: "must be integer,null" }];
                          return false;
                        }
                        if (errors === _errs10) {
                          if (typeof data6 == "number" && isFinite(data6)) {
                            if (data6 < 0 || isNaN(data6)) {
                              validate20.errors = [{ instancePath: instancePath + "/scanned", schemaPath: "#/properties/scanned/minimum", keyword: "minimum", params: { comparison: ">=", limit: 0 }, message: "must be >= 0" }];
                              return false;
                            }
                          }
                        }
                        var valid0 = _errs10 === errors;
                      } else {
                        var valid0 = true;
                      }
                      if (valid0) {
                        if (data.window_from !== void 0) {
                          let data7 = data.window_from;
                          const _errs12 = errors;
                          if (typeof data7 !== "string" && data7 !== null) {
                            validate20.errors = [{ instancePath: instancePath + "/window_from", schemaPath: "#/properties/window_from/type", keyword: "type", params: { type: schema31.properties.window_from.type }, message: "must be string,null" }];
                            return false;
                          }
                          if (errors === _errs12) {
                            if (typeof data7 === "string") {
                              if (!pattern5.test(data7)) {
                                validate20.errors = [{ instancePath: instancePath + "/window_from", schemaPath: "#/properties/window_from/pattern", keyword: "pattern", params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?Z$" }, message: 'must match pattern "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?Z$"' }];
                                return false;
                              }
                            }
                          }
                          var valid0 = _errs12 === errors;
                        } else {
                          var valid0 = true;
                        }
                        if (valid0) {
                          if (data.through_utc !== void 0) {
                            let data8 = data.through_utc;
                            const _errs14 = errors;
                            if (typeof data8 !== "string" && data8 !== null) {
                              validate20.errors = [{ instancePath: instancePath + "/through_utc", schemaPath: "#/properties/through_utc/type", keyword: "type", params: { type: schema31.properties.through_utc.type }, message: "must be string,null" }];
                              return false;
                            }
                            if (errors === _errs14) {
                              if (typeof data8 === "string") {
                                if (!pattern5.test(data8)) {
                                  validate20.errors = [{ instancePath: instancePath + "/through_utc", schemaPath: "#/properties/through_utc/pattern", keyword: "pattern", params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?Z$" }, message: 'must match pattern "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?Z$"' }];
                                  return false;
                                }
                              }
                            }
                            var valid0 = _errs14 === errors;
                          } else {
                            var valid0 = true;
                          }
                          if (valid0) {
                            if (data.archive !== void 0) {
                              let data9 = data.archive;
                              const _errs16 = errors;
                              if (typeof data9 !== "string" && data9 !== null) {
                                validate20.errors = [{ instancePath: instancePath + "/archive", schemaPath: "#/properties/archive/type", keyword: "type", params: { type: schema31.properties.archive.type }, message: "must be string,null" }];
                                return false;
                              }
                              var valid0 = _errs16 === errors;
                            } else {
                              var valid0 = true;
                            }
                            if (valid0) {
                              if (data.gaps !== void 0) {
                                let data10 = data.gaps;
                                const _errs18 = errors;
                                if (errors === _errs18) {
                                  if (Array.isArray(data10)) {
                                    var valid1 = true;
                                    const len0 = data10.length;
                                    for (let i0 = 0; i0 < len0; i0++) {
                                      let data11 = data10[i0];
                                      const _errs20 = errors;
                                      if (errors === _errs20) {
                                        if (typeof data11 === "string") {
                                          if (func2(data11) < 1) {
                                            validate20.errors = [{ instancePath: instancePath + "/gaps/" + i0, schemaPath: "#/properties/gaps/items/minLength", keyword: "minLength", params: { limit: 1 }, message: "must NOT have fewer than 1 characters" }];
                                            return false;
                                          }
                                        } else {
                                          validate20.errors = [{ instancePath: instancePath + "/gaps/" + i0, schemaPath: "#/properties/gaps/items/type", keyword: "type", params: { type: "string" }, message: "must be string" }];
                                          return false;
                                        }
                                      }
                                      var valid1 = _errs20 === errors;
                                      if (!valid1) {
                                        break;
                                      }
                                    }
                                  } else {
                                    validate20.errors = [{ instancePath: instancePath + "/gaps", schemaPath: "#/properties/gaps/type", keyword: "type", params: { type: "array" }, message: "must be array" }];
                                    return false;
                                  }
                                }
                                var valid0 = _errs18 === errors;
                              } else {
                                var valid0 = true;
                              }
                              if (valid0) {
                                if (data.items !== void 0) {
                                  let data12 = data.items;
                                  const _errs22 = errors;
                                  if (errors === _errs22) {
                                    if (Array.isArray(data12)) {
                                      var valid2 = true;
                                      const len1 = data12.length;
                                      for (let i1 = 0; i1 < len1; i1++) {
                                        let data13 = data12[i1];
                                        const _errs24 = errors;
                                        if (errors === _errs24) {
                                          if (data13 && typeof data13 == "object" && !Array.isArray(data13)) {
                                            let missing1;
                                            if (data13.id === void 0 && (missing1 = "id") || data13.beat === void 0 && (missing1 = "beat") || data13.topic === void 0 && (missing1 = "topic") || data13.title === void 0 && (missing1 = "title") || data13.finding === void 0 && (missing1 = "finding") || data13.kind === void 0 && (missing1 = "kind") || data13.kind_note === void 0 && (missing1 = "kind_note") || data13.verification === void 0 && (missing1 = "verification") || data13.counter === void 0 && (missing1 = "counter") || data13.why === void 0 && (missing1 = "why") || data13.question === void 0 && (missing1 = "question") || data13.publisher === void 0 && (missing1 = "publisher") || data13.author === void 0 && (missing1 = "author") || data13.url === void 0 && (missing1 = "url") || data13.url_status === void 0 && (missing1 = "url_status") || data13.published_utc === void 0 && (missing1 = "published_utc") || data13.published_precision === void 0 && (missing1 = "published_precision") || data13.retrieved_utc === void 0 && (missing1 = "retrieved_utc") || data13.freshness === void 0 && (missing1 = "freshness") || data13.sponsored === void 0 && (missing1 = "sponsored") || data13.body === void 0 && (missing1 = "body") || data13.body_status === void 0 && (missing1 = "body_status") || data13.media === void 0 && (missing1 = "media") || data13.evidence === void 0 && (missing1 = "evidence") || data13.source_ref === void 0 && (missing1 = "source_ref") || data13.prior_id === void 0 && (missing1 = "prior_id")) {
                                              validate20.errors = [{ instancePath: instancePath + "/items/" + i1, schemaPath: "#/properties/items/items/required", keyword: "required", params: { missingProperty: missing1 }, message: "must have required property '" + missing1 + "'" }];
                                              return false;
                                            } else {
                                              const _errs26 = errors;
                                              for (const key1 in data13) {
                                                if (!func1.call(schema31.properties.items.items.properties, key1)) {
                                                  validate20.errors = [{ instancePath: instancePath + "/items/" + i1, schemaPath: "#/properties/items/items/additionalProperties", keyword: "additionalProperties", params: { additionalProperty: key1 }, message: "must NOT have additional properties" }];
                                                  return false;
                                                  break;
                                                }
                                              }
                                              if (_errs26 === errors) {
                                                if (data13.id !== void 0) {
                                                  let data14 = data13.id;
                                                  const _errs27 = errors;
                                                  if (errors === _errs27) {
                                                    if (typeof data14 === "string") {
                                                      if (!pattern7.test(data14)) {
                                                        validate20.errors = [{ instancePath: instancePath + "/items/" + i1 + "/id", schemaPath: "#/properties/items/items/properties/id/pattern", keyword: "pattern", params: { pattern: "^(newsletters|linkedin|industry):.+" }, message: 'must match pattern "^(newsletters|linkedin|industry):.+"' }];
                                                        return false;
                                                      }
                                                    } else {
                                                      validate20.errors = [{ instancePath: instancePath + "/items/" + i1 + "/id", schemaPath: "#/properties/items/items/properties/id/type", keyword: "type", params: { type: "string" }, message: "must be string" }];
                                                      return false;
                                                    }
                                                  }
                                                  var valid3 = _errs27 === errors;
                                                } else {
                                                  var valid3 = true;
                                                }
                                                if (valid3) {
                                                  if (data13.beat !== void 0) {
                                                    let data15 = data13.beat;
                                                    const _errs29 = errors;
                                                    if (!(data15 === "ai_news" || data15 === "thought_leadership" || data15 === "workarounds" || data15 === "demand_gen" || data15 === null)) {
                                                      validate20.errors = [{ instancePath: instancePath + "/items/" + i1 + "/beat", schemaPath: "#/properties/items/items/properties/beat/enum", keyword: "enum", params: { allowedValues: schema31.properties.items.items.properties.beat.enum }, message: "must be equal to one of the allowed values" }];
                                                      return false;
                                                    }
                                                    var valid3 = _errs29 === errors;
                                                  } else {
                                                    var valid3 = true;
                                                  }
                                                  if (valid3) {
                                                    if (data13.topic !== void 0) {
                                                      let data16 = data13.topic;
                                                      const _errs30 = errors;
                                                      if (typeof data16 !== "string" && data16 !== null) {
                                                        validate20.errors = [{ instancePath: instancePath + "/items/" + i1 + "/topic", schemaPath: "#/properties/items/items/properties/topic/type", keyword: "type", params: { type: schema31.properties.items.items.properties.topic.type }, message: "must be string,null" }];
                                                        return false;
                                                      }
                                                      var valid3 = _errs30 === errors;
                                                    } else {
                                                      var valid3 = true;
                                                    }
                                                    if (valid3) {
                                                      if (data13.title !== void 0) {
                                                        let data17 = data13.title;
                                                        const _errs32 = errors;
                                                        if (errors === _errs32) {
                                                          if (typeof data17 === "string") {
                                                            if (func2(data17) < 1) {
                                                              validate20.errors = [{ instancePath: instancePath + "/items/" + i1 + "/title", schemaPath: "#/properties/items/items/properties/title/minLength", keyword: "minLength", params: { limit: 1 }, message: "must NOT have fewer than 1 characters" }];
                                                              return false;
                                                            }
                                                          } else {
                                                            validate20.errors = [{ instancePath: instancePath + "/items/" + i1 + "/title", schemaPath: "#/properties/items/items/properties/title/type", keyword: "type", params: { type: "string" }, message: "must be string" }];
                                                            return false;
                                                          }
                                                        }
                                                        var valid3 = _errs32 === errors;
                                                      } else {
                                                        var valid3 = true;
                                                      }
                                                      if (valid3) {
                                                        if (data13.finding !== void 0) {
                                                          let data18 = data13.finding;
                                                          const _errs34 = errors;
                                                          if (errors === _errs34) {
                                                            if (typeof data18 === "string") {
                                                              if (func2(data18) < 1) {
                                                                validate20.errors = [{ instancePath: instancePath + "/items/" + i1 + "/finding", schemaPath: "#/properties/items/items/properties/finding/minLength", keyword: "minLength", params: { limit: 1 }, message: "must NOT have fewer than 1 characters" }];
                                                                return false;
                                                              }
                                                            } else {
                                                              validate20.errors = [{ instancePath: instancePath + "/items/" + i1 + "/finding", schemaPath: "#/properties/items/items/properties/finding/type", keyword: "type", params: { type: "string" }, message: "must be string" }];
                                                              return false;
                                                            }
                                                          }
                                                          var valid3 = _errs34 === errors;
                                                        } else {
                                                          var valid3 = true;
                                                        }
                                                        if (valid3) {
                                                          if (data13.kind !== void 0) {
                                                            let data19 = data13.kind;
                                                            const _errs36 = errors;
                                                            if (!(data19 === "announcement" || data19 === "observed_result" || data19 === "opinion" || data19 === "rumor" || data19 === "unclassified")) {
                                                              validate20.errors = [{ instancePath: instancePath + "/items/" + i1 + "/kind", schemaPath: "#/properties/items/items/properties/kind/enum", keyword: "enum", params: { allowedValues: schema31.properties.items.items.properties.kind.enum }, message: "must be equal to one of the allowed values" }];
                                                              return false;
                                                            }
                                                            var valid3 = _errs36 === errors;
                                                          } else {
                                                            var valid3 = true;
                                                          }
                                                          if (valid3) {
                                                            if (data13.kind_note !== void 0) {
                                                              let data20 = data13.kind_note;
                                                              const _errs37 = errors;
                                                              if (typeof data20 !== "string" && data20 !== null) {
                                                                validate20.errors = [{ instancePath: instancePath + "/items/" + i1 + "/kind_note", schemaPath: "#/properties/items/items/properties/kind_note/type", keyword: "type", params: { type: schema31.properties.items.items.properties.kind_note.type }, message: "must be string,null" }];
                                                                return false;
                                                              }
                                                              var valid3 = _errs37 === errors;
                                                            } else {
                                                              var valid3 = true;
                                                            }
                                                            if (valid3) {
                                                              if (data13.verification !== void 0) {
                                                                let data21 = data13.verification;
                                                                const _errs39 = errors;
                                                                if (!(data21 === "original_opened" || data21 === "secondary_only" || data21 === "not_checked")) {
                                                                  validate20.errors = [{ instancePath: instancePath + "/items/" + i1 + "/verification", schemaPath: "#/properties/items/items/properties/verification/enum", keyword: "enum", params: { allowedValues: schema31.properties.items.items.properties.verification.enum }, message: "must be equal to one of the allowed values" }];
                                                                  return false;
                                                                }
                                                                var valid3 = _errs39 === errors;
                                                              } else {
                                                                var valid3 = true;
                                                              }
                                                              if (valid3) {
                                                                if (data13.counter !== void 0) {
                                                                  let data22 = data13.counter;
                                                                  const _errs40 = errors;
                                                                  if (typeof data22 !== "string" && data22 !== null) {
                                                                    validate20.errors = [{ instancePath: instancePath + "/items/" + i1 + "/counter", schemaPath: "#/properties/items/items/properties/counter/type", keyword: "type", params: { type: schema31.properties.items.items.properties.counter.type }, message: "must be string,null" }];
                                                                    return false;
                                                                  }
                                                                  var valid3 = _errs40 === errors;
                                                                } else {
                                                                  var valid3 = true;
                                                                }
                                                                if (valid3) {
                                                                  if (data13.why !== void 0) {
                                                                    let data23 = data13.why;
                                                                    const _errs42 = errors;
                                                                    if (typeof data23 !== "string" && data23 !== null) {
                                                                      validate20.errors = [{ instancePath: instancePath + "/items/" + i1 + "/why", schemaPath: "#/properties/items/items/properties/why/type", keyword: "type", params: { type: schema31.properties.items.items.properties.why.type }, message: "must be string,null" }];
                                                                      return false;
                                                                    }
                                                                    var valid3 = _errs42 === errors;
                                                                  } else {
                                                                    var valid3 = true;
                                                                  }
                                                                  if (valid3) {
                                                                    if (data13.question !== void 0) {
                                                                      let data24 = data13.question;
                                                                      const _errs44 = errors;
                                                                      if (typeof data24 !== "string" && data24 !== null) {
                                                                        validate20.errors = [{ instancePath: instancePath + "/items/" + i1 + "/question", schemaPath: "#/properties/items/items/properties/question/type", keyword: "type", params: { type: schema31.properties.items.items.properties.question.type }, message: "must be string,null" }];
                                                                        return false;
                                                                      }
                                                                      var valid3 = _errs44 === errors;
                                                                    } else {
                                                                      var valid3 = true;
                                                                    }
                                                                    if (valid3) {
                                                                      if (data13.publisher !== void 0) {
                                                                        let data25 = data13.publisher;
                                                                        const _errs46 = errors;
                                                                        if (errors === _errs46) {
                                                                          if (typeof data25 === "string") {
                                                                            if (func2(data25) < 1) {
                                                                              validate20.errors = [{ instancePath: instancePath + "/items/" + i1 + "/publisher", schemaPath: "#/properties/items/items/properties/publisher/minLength", keyword: "minLength", params: { limit: 1 }, message: "must NOT have fewer than 1 characters" }];
                                                                              return false;
                                                                            }
                                                                          } else {
                                                                            validate20.errors = [{ instancePath: instancePath + "/items/" + i1 + "/publisher", schemaPath: "#/properties/items/items/properties/publisher/type", keyword: "type", params: { type: "string" }, message: "must be string" }];
                                                                            return false;
                                                                          }
                                                                        }
                                                                        var valid3 = _errs46 === errors;
                                                                      } else {
                                                                        var valid3 = true;
                                                                      }
                                                                      if (valid3) {
                                                                        if (data13.author !== void 0) {
                                                                          let data26 = data13.author;
                                                                          const _errs48 = errors;
                                                                          if (typeof data26 !== "string" && data26 !== null) {
                                                                            validate20.errors = [{ instancePath: instancePath + "/items/" + i1 + "/author", schemaPath: "#/properties/items/items/properties/author/type", keyword: "type", params: { type: schema31.properties.items.items.properties.author.type }, message: "must be string,null" }];
                                                                            return false;
                                                                          }
                                                                          var valid3 = _errs48 === errors;
                                                                        } else {
                                                                          var valid3 = true;
                                                                        }
                                                                        if (valid3) {
                                                                          if (data13.url !== void 0) {
                                                                            let data27 = data13.url;
                                                                            const _errs50 = errors;
                                                                            if (typeof data27 !== "string" && data27 !== null) {
                                                                              validate20.errors = [{ instancePath: instancePath + "/items/" + i1 + "/url", schemaPath: "#/properties/items/items/properties/url/type", keyword: "type", params: { type: schema31.properties.items.items.properties.url.type }, message: "must be string,null" }];
                                                                              return false;
                                                                            }
                                                                            if (errors === _errs50) {
                                                                              if (typeof data27 === "string") {
                                                                                if (!pattern8.test(data27)) {
                                                                                  validate20.errors = [{ instancePath: instancePath + "/items/" + i1 + "/url", schemaPath: "#/properties/items/items/properties/url/pattern", keyword: "pattern", params: { pattern: "^https://" }, message: 'must match pattern "^https://"' }];
                                                                                  return false;
                                                                                }
                                                                              }
                                                                            }
                                                                            var valid3 = _errs50 === errors;
                                                                          } else {
                                                                            var valid3 = true;
                                                                          }
                                                                          if (valid3) {
                                                                            if (data13.url_status !== void 0) {
                                                                              let data28 = data13.url_status;
                                                                              const _errs52 = errors;
                                                                              if (!(data28 === "direct" || data28 === "unresolved_redirect" || data28 === "none")) {
                                                                                validate20.errors = [{ instancePath: instancePath + "/items/" + i1 + "/url_status", schemaPath: "#/properties/items/items/properties/url_status/enum", keyword: "enum", params: { allowedValues: schema31.properties.items.items.properties.url_status.enum }, message: "must be equal to one of the allowed values" }];
                                                                                return false;
                                                                              }
                                                                              var valid3 = _errs52 === errors;
                                                                            } else {
                                                                              var valid3 = true;
                                                                            }
                                                                            if (valid3) {
                                                                              if (data13.published_utc !== void 0) {
                                                                                let data29 = data13.published_utc;
                                                                                const _errs53 = errors;
                                                                                if (typeof data29 !== "string" && data29 !== null) {
                                                                                  validate20.errors = [{ instancePath: instancePath + "/items/" + i1 + "/published_utc", schemaPath: "#/properties/items/items/properties/published_utc/type", keyword: "type", params: { type: schema31.properties.items.items.properties.published_utc.type }, message: "must be string,null" }];
                                                                                  return false;
                                                                                }
                                                                                if (errors === _errs53) {
                                                                                  if (typeof data29 === "string") {
                                                                                    if (!pattern9.test(data29)) {
                                                                                      validate20.errors = [{ instancePath: instancePath + "/items/" + i1 + "/published_utc", schemaPath: "#/properties/items/items/properties/published_utc/pattern", keyword: "pattern", params: { pattern: "^\\d{4}-\\d{2}-\\d{2}(T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?Z)?$" }, message: 'must match pattern "^\\d{4}-\\d{2}-\\d{2}(T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?Z)?$"' }];
                                                                                      return false;
                                                                                    }
                                                                                  }
                                                                                }
                                                                                var valid3 = _errs53 === errors;
                                                                              } else {
                                                                                var valid3 = true;
                                                                              }
                                                                              if (valid3) {
                                                                                if (data13.published_precision !== void 0) {
                                                                                  let data30 = data13.published_precision;
                                                                                  const _errs55 = errors;
                                                                                  if (!(data30 === "exact" || data30 === "day" || data30 === "updated" || data30 === "estimated" || data30 === "received" || data30 === "unknown")) {
                                                                                    validate20.errors = [{ instancePath: instancePath + "/items/" + i1 + "/published_precision", schemaPath: "#/properties/items/items/properties/published_precision/enum", keyword: "enum", params: { allowedValues: schema31.properties.items.items.properties.published_precision.enum }, message: "must be equal to one of the allowed values" }];
                                                                                    return false;
                                                                                  }
                                                                                  var valid3 = _errs55 === errors;
                                                                                } else {
                                                                                  var valid3 = true;
                                                                                }
                                                                                if (valid3) {
                                                                                  if (data13.retrieved_utc !== void 0) {
                                                                                    let data31 = data13.retrieved_utc;
                                                                                    const _errs56 = errors;
                                                                                    if (errors === _errs56) {
                                                                                      if (typeof data31 === "string") {
                                                                                        if (!pattern5.test(data31)) {
                                                                                          validate20.errors = [{ instancePath: instancePath + "/items/" + i1 + "/retrieved_utc", schemaPath: "#/properties/items/items/properties/retrieved_utc/pattern", keyword: "pattern", params: { pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?Z$" }, message: 'must match pattern "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?Z$"' }];
                                                                                          return false;
                                                                                        }
                                                                                      } else {
                                                                                        validate20.errors = [{ instancePath: instancePath + "/items/" + i1 + "/retrieved_utc", schemaPath: "#/properties/items/items/properties/retrieved_utc/type", keyword: "type", params: { type: "string" }, message: "must be string" }];
                                                                                        return false;
                                                                                      }
                                                                                    }
                                                                                    var valid3 = _errs56 === errors;
                                                                                  } else {
                                                                                    var valid3 = true;
                                                                                  }
                                                                                  if (valid3) {
                                                                                    if (data13.freshness !== void 0) {
                                                                                      let data32 = data13.freshness;
                                                                                      const _errs58 = errors;
                                                                                      if (!(data32 === "new" || data32 === "context" || data32 === "unknown")) {
                                                                                        validate20.errors = [{ instancePath: instancePath + "/items/" + i1 + "/freshness", schemaPath: "#/properties/items/items/properties/freshness/enum", keyword: "enum", params: { allowedValues: schema31.properties.items.items.properties.freshness.enum }, message: "must be equal to one of the allowed values" }];
                                                                                        return false;
                                                                                      }
                                                                                      var valid3 = _errs58 === errors;
                                                                                    } else {
                                                                                      var valid3 = true;
                                                                                    }
                                                                                    if (valid3) {
                                                                                      if (data13.sponsored !== void 0) {
                                                                                        const _errs59 = errors;
                                                                                        if (typeof data13.sponsored !== "boolean") {
                                                                                          validate20.errors = [{ instancePath: instancePath + "/items/" + i1 + "/sponsored", schemaPath: "#/properties/items/items/properties/sponsored/type", keyword: "type", params: { type: "boolean" }, message: "must be boolean" }];
                                                                                          return false;
                                                                                        }
                                                                                        var valid3 = _errs59 === errors;
                                                                                      } else {
                                                                                        var valid3 = true;
                                                                                      }
                                                                                      if (valid3) {
                                                                                        if (data13.body !== void 0) {
                                                                                          let data34 = data13.body;
                                                                                          const _errs61 = errors;
                                                                                          if (typeof data34 !== "string" && data34 !== null) {
                                                                                            validate20.errors = [{ instancePath: instancePath + "/items/" + i1 + "/body", schemaPath: "#/properties/items/items/properties/body/type", keyword: "type", params: { type: schema31.properties.items.items.properties.body.type }, message: "must be string,null" }];
                                                                                            return false;
                                                                                          }
                                                                                          var valid3 = _errs61 === errors;
                                                                                        } else {
                                                                                          var valid3 = true;
                                                                                        }
                                                                                        if (valid3) {
                                                                                          if (data13.body_status !== void 0) {
                                                                                            let data35 = data13.body_status;
                                                                                            const _errs63 = errors;
                                                                                            if (!(data35 === "complete" || data35 === "incomplete" || data35 === "not_captured" || data35 === "none")) {
                                                                                              validate20.errors = [{ instancePath: instancePath + "/items/" + i1 + "/body_status", schemaPath: "#/properties/items/items/properties/body_status/enum", keyword: "enum", params: { allowedValues: schema31.properties.items.items.properties.body_status.enum }, message: "must be equal to one of the allowed values" }];
                                                                                              return false;
                                                                                            }
                                                                                            var valid3 = _errs63 === errors;
                                                                                          } else {
                                                                                            var valid3 = true;
                                                                                          }
                                                                                          if (valid3) {
                                                                                            if (data13.media !== void 0) {
                                                                                              let data36 = data13.media;
                                                                                              const _errs64 = errors;
                                                                                              if (errors === _errs64) {
                                                                                                if (Array.isArray(data36)) {
                                                                                                  var valid4 = true;
                                                                                                  const len2 = data36.length;
                                                                                                  for (let i2 = 0; i2 < len2; i2++) {
                                                                                                    let data37 = data36[i2];
                                                                                                    const _errs66 = errors;
                                                                                                    if (errors === _errs66) {
                                                                                                      if (data37 && typeof data37 == "object" && !Array.isArray(data37)) {
                                                                                                        let missing2;
                                                                                                        if (data37.ref === void 0 && (missing2 = "ref") || data37.type === void 0 && (missing2 = "type") || data37.alt === void 0 && (missing2 = "alt") || data37.limitation === void 0 && (missing2 = "limitation")) {
                                                                                                          validate20.errors = [{ instancePath: instancePath + "/items/" + i1 + "/media/" + i2, schemaPath: "#/properties/items/items/properties/media/items/required", keyword: "required", params: { missingProperty: missing2 }, message: "must have required property '" + missing2 + "'" }];
                                                                                                          return false;
                                                                                                        } else {
                                                                                                          const _errs68 = errors;
                                                                                                          for (const key2 in data37) {
                                                                                                            if (!(key2 === "ref" || key2 === "type" || key2 === "alt" || key2 === "limitation")) {
                                                                                                              validate20.errors = [{ instancePath: instancePath + "/items/" + i1 + "/media/" + i2, schemaPath: "#/properties/items/items/properties/media/items/additionalProperties", keyword: "additionalProperties", params: { additionalProperty: key2 }, message: "must NOT have additional properties" }];
                                                                                                              return false;
                                                                                                              break;
                                                                                                            }
                                                                                                          }
                                                                                                          if (_errs68 === errors) {
                                                                                                            if (data37.ref !== void 0) {
                                                                                                              let data38 = data37.ref;
                                                                                                              const _errs69 = errors;
                                                                                                              if (errors === _errs69) {
                                                                                                                if (typeof data38 === "string") {
                                                                                                                  if (func2(data38) < 1) {
                                                                                                                    validate20.errors = [{ instancePath: instancePath + "/items/" + i1 + "/media/" + i2 + "/ref", schemaPath: "#/properties/items/items/properties/media/items/properties/ref/minLength", keyword: "minLength", params: { limit: 1 }, message: "must NOT have fewer than 1 characters" }];
                                                                                                                    return false;
                                                                                                                  }
                                                                                                                } else {
                                                                                                                  validate20.errors = [{ instancePath: instancePath + "/items/" + i1 + "/media/" + i2 + "/ref", schemaPath: "#/properties/items/items/properties/media/items/properties/ref/type", keyword: "type", params: { type: "string" }, message: "must be string" }];
                                                                                                                  return false;
                                                                                                                }
                                                                                                              }
                                                                                                              var valid5 = _errs69 === errors;
                                                                                                            } else {
                                                                                                              var valid5 = true;
                                                                                                            }
                                                                                                            if (valid5) {
                                                                                                              if (data37.type !== void 0) {
                                                                                                                let data39 = data37.type;
                                                                                                                const _errs71 = errors;
                                                                                                                if (errors === _errs71) {
                                                                                                                  if (typeof data39 === "string") {
                                                                                                                    if (func2(data39) < 1) {
                                                                                                                      validate20.errors = [{ instancePath: instancePath + "/items/" + i1 + "/media/" + i2 + "/type", schemaPath: "#/properties/items/items/properties/media/items/properties/type/minLength", keyword: "minLength", params: { limit: 1 }, message: "must NOT have fewer than 1 characters" }];
                                                                                                                      return false;
                                                                                                                    }
                                                                                                                  } else {
                                                                                                                    validate20.errors = [{ instancePath: instancePath + "/items/" + i1 + "/media/" + i2 + "/type", schemaPath: "#/properties/items/items/properties/media/items/properties/type/type", keyword: "type", params: { type: "string" }, message: "must be string" }];
                                                                                                                    return false;
                                                                                                                  }
                                                                                                                }
                                                                                                                var valid5 = _errs71 === errors;
                                                                                                              } else {
                                                                                                                var valid5 = true;
                                                                                                              }
                                                                                                              if (valid5) {
                                                                                                                if (data37.alt !== void 0) {
                                                                                                                  let data40 = data37.alt;
                                                                                                                  const _errs73 = errors;
                                                                                                                  if (typeof data40 !== "string" && data40 !== null) {
                                                                                                                    validate20.errors = [{ instancePath: instancePath + "/items/" + i1 + "/media/" + i2 + "/alt", schemaPath: "#/properties/items/items/properties/media/items/properties/alt/type", keyword: "type", params: { type: schema31.properties.items.items.properties.media.items.properties.alt.type }, message: "must be string,null" }];
                                                                                                                    return false;
                                                                                                                  }
                                                                                                                  var valid5 = _errs73 === errors;
                                                                                                                } else {
                                                                                                                  var valid5 = true;
                                                                                                                }
                                                                                                                if (valid5) {
                                                                                                                  if (data37.limitation !== void 0) {
                                                                                                                    let data41 = data37.limitation;
                                                                                                                    const _errs75 = errors;
                                                                                                                    if (typeof data41 !== "string" && data41 !== null) {
                                                                                                                      validate20.errors = [{ instancePath: instancePath + "/items/" + i1 + "/media/" + i2 + "/limitation", schemaPath: "#/properties/items/items/properties/media/items/properties/limitation/type", keyword: "type", params: { type: schema31.properties.items.items.properties.media.items.properties.limitation.type }, message: "must be string,null" }];
                                                                                                                      return false;
                                                                                                                    }
                                                                                                                    var valid5 = _errs75 === errors;
                                                                                                                  } else {
                                                                                                                    var valid5 = true;
                                                                                                                  }
                                                                                                                }
                                                                                                              }
                                                                                                            }
                                                                                                          }
                                                                                                        }
                                                                                                      } else {
                                                                                                        validate20.errors = [{ instancePath: instancePath + "/items/" + i1 + "/media/" + i2, schemaPath: "#/properties/items/items/properties/media/items/type", keyword: "type", params: { type: "object" }, message: "must be object" }];
                                                                                                        return false;
                                                                                                      }
                                                                                                    }
                                                                                                    var valid4 = _errs66 === errors;
                                                                                                    if (!valid4) {
                                                                                                      break;
                                                                                                    }
                                                                                                  }
                                                                                                } else {
                                                                                                  validate20.errors = [{ instancePath: instancePath + "/items/" + i1 + "/media", schemaPath: "#/properties/items/items/properties/media/type", keyword: "type", params: { type: "array" }, message: "must be array" }];
                                                                                                  return false;
                                                                                                }
                                                                                              }
                                                                                              var valid3 = _errs64 === errors;
                                                                                            } else {
                                                                                              var valid3 = true;
                                                                                            }
                                                                                            if (valid3) {
                                                                                              if (data13.evidence !== void 0) {
                                                                                                let data42 = data13.evidence;
                                                                                                const _errs77 = errors;
                                                                                                if (errors === _errs77) {
                                                                                                  if (Array.isArray(data42)) {
                                                                                                    var valid6 = true;
                                                                                                    const len3 = data42.length;
                                                                                                    for (let i3 = 0; i3 < len3; i3++) {
                                                                                                      let data43 = data42[i3];
                                                                                                      const _errs79 = errors;
                                                                                                      if (errors === _errs79) {
                                                                                                        if (data43 && typeof data43 == "object" && !Array.isArray(data43)) {
                                                                                                          let missing3;
                                                                                                          if (data43.publisher === void 0 && (missing3 = "publisher") || data43.url === void 0 && (missing3 = "url") || data43.published_utc === void 0 && (missing3 = "published_utc") || data43.role === void 0 && (missing3 = "role") || data43.note === void 0 && (missing3 = "note") || data43.opened === void 0 && (missing3 = "opened")) {
                                                                                                            validate20.errors = [{ instancePath: instancePath + "/items/" + i1 + "/evidence/" + i3, schemaPath: "#/properties/items/items/properties/evidence/items/required", keyword: "required", params: { missingProperty: missing3 }, message: "must have required property '" + missing3 + "'" }];
                                                                                                            return false;
                                                                                                          } else {
                                                                                                            const _errs81 = errors;
                                                                                                            for (const key3 in data43) {
                                                                                                              if (!(key3 === "publisher" || key3 === "url" || key3 === "published_utc" || key3 === "role" || key3 === "note" || key3 === "opened")) {
                                                                                                                validate20.errors = [{ instancePath: instancePath + "/items/" + i1 + "/evidence/" + i3, schemaPath: "#/properties/items/items/properties/evidence/items/additionalProperties", keyword: "additionalProperties", params: { additionalProperty: key3 }, message: "must NOT have additional properties" }];
                                                                                                                return false;
                                                                                                                break;
                                                                                                              }
                                                                                                            }
                                                                                                            if (_errs81 === errors) {
                                                                                                              if (data43.publisher !== void 0) {
                                                                                                                let data44 = data43.publisher;
                                                                                                                const _errs82 = errors;
                                                                                                                if (errors === _errs82) {
                                                                                                                  if (typeof data44 === "string") {
                                                                                                                    if (func2(data44) < 1) {
                                                                                                                      validate20.errors = [{ instancePath: instancePath + "/items/" + i1 + "/evidence/" + i3 + "/publisher", schemaPath: "#/properties/items/items/properties/evidence/items/properties/publisher/minLength", keyword: "minLength", params: { limit: 1 }, message: "must NOT have fewer than 1 characters" }];
                                                                                                                      return false;
                                                                                                                    }
                                                                                                                  } else {
                                                                                                                    validate20.errors = [{ instancePath: instancePath + "/items/" + i1 + "/evidence/" + i3 + "/publisher", schemaPath: "#/properties/items/items/properties/evidence/items/properties/publisher/type", keyword: "type", params: { type: "string" }, message: "must be string" }];
                                                                                                                    return false;
                                                                                                                  }
                                                                                                                }
                                                                                                                var valid7 = _errs82 === errors;
                                                                                                              } else {
                                                                                                                var valid7 = true;
                                                                                                              }
                                                                                                              if (valid7) {
                                                                                                                if (data43.url !== void 0) {
                                                                                                                  let data45 = data43.url;
                                                                                                                  const _errs84 = errors;
                                                                                                                  if (errors === _errs84) {
                                                                                                                    if (typeof data45 === "string") {
                                                                                                                      if (!pattern8.test(data45)) {
                                                                                                                        validate20.errors = [{ instancePath: instancePath + "/items/" + i1 + "/evidence/" + i3 + "/url", schemaPath: "#/properties/items/items/properties/evidence/items/properties/url/pattern", keyword: "pattern", params: { pattern: "^https://" }, message: 'must match pattern "^https://"' }];
                                                                                                                        return false;
                                                                                                                      }
                                                                                                                    } else {
                                                                                                                      validate20.errors = [{ instancePath: instancePath + "/items/" + i1 + "/evidence/" + i3 + "/url", schemaPath: "#/properties/items/items/properties/evidence/items/properties/url/type", keyword: "type", params: { type: "string" }, message: "must be string" }];
                                                                                                                      return false;
                                                                                                                    }
                                                                                                                  }
                                                                                                                  var valid7 = _errs84 === errors;
                                                                                                                } else {
                                                                                                                  var valid7 = true;
                                                                                                                }
                                                                                                                if (valid7) {
                                                                                                                  if (data43.published_utc !== void 0) {
                                                                                                                    let data46 = data43.published_utc;
                                                                                                                    const _errs86 = errors;
                                                                                                                    if (typeof data46 !== "string" && data46 !== null) {
                                                                                                                      validate20.errors = [{ instancePath: instancePath + "/items/" + i1 + "/evidence/" + i3 + "/published_utc", schemaPath: "#/properties/items/items/properties/evidence/items/properties/published_utc/type", keyword: "type", params: { type: schema31.properties.items.items.properties.evidence.items.properties.published_utc.type }, message: "must be string,null" }];
                                                                                                                      return false;
                                                                                                                    }
                                                                                                                    if (errors === _errs86) {
                                                                                                                      if (typeof data46 === "string") {
                                                                                                                        if (!pattern9.test(data46)) {
                                                                                                                          validate20.errors = [{ instancePath: instancePath + "/items/" + i1 + "/evidence/" + i3 + "/published_utc", schemaPath: "#/properties/items/items/properties/evidence/items/properties/published_utc/pattern", keyword: "pattern", params: { pattern: "^\\d{4}-\\d{2}-\\d{2}(T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?Z)?$" }, message: 'must match pattern "^\\d{4}-\\d{2}-\\d{2}(T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?Z)?$"' }];
                                                                                                                          return false;
                                                                                                                        }
                                                                                                                      }
                                                                                                                    }
                                                                                                                    var valid7 = _errs86 === errors;
                                                                                                                  } else {
                                                                                                                    var valid7 = true;
                                                                                                                  }
                                                                                                                  if (valid7) {
                                                                                                                    if (data43.role !== void 0) {
                                                                                                                      let data47 = data43.role;
                                                                                                                      const _errs88 = errors;
                                                                                                                      if (!(data47 === "supports" || data47 === "counters" || data47 === "context")) {
                                                                                                                        validate20.errors = [{ instancePath: instancePath + "/items/" + i1 + "/evidence/" + i3 + "/role", schemaPath: "#/properties/items/items/properties/evidence/items/properties/role/enum", keyword: "enum", params: { allowedValues: schema31.properties.items.items.properties.evidence.items.properties.role.enum }, message: "must be equal to one of the allowed values" }];
                                                                                                                        return false;
                                                                                                                      }
                                                                                                                      var valid7 = _errs88 === errors;
                                                                                                                    } else {
                                                                                                                      var valid7 = true;
                                                                                                                    }
                                                                                                                    if (valid7) {
                                                                                                                      if (data43.note !== void 0) {
                                                                                                                        let data48 = data43.note;
                                                                                                                        const _errs89 = errors;
                                                                                                                        if (typeof data48 !== "string" && data48 !== null) {
                                                                                                                          validate20.errors = [{ instancePath: instancePath + "/items/" + i1 + "/evidence/" + i3 + "/note", schemaPath: "#/properties/items/items/properties/evidence/items/properties/note/type", keyword: "type", params: { type: schema31.properties.items.items.properties.evidence.items.properties.note.type }, message: "must be string,null" }];
                                                                                                                          return false;
                                                                                                                        }
                                                                                                                        var valid7 = _errs89 === errors;
                                                                                                                      } else {
                                                                                                                        var valid7 = true;
                                                                                                                      }
                                                                                                                      if (valid7) {
                                                                                                                        if (data43.opened !== void 0) {
                                                                                                                          const _errs91 = errors;
                                                                                                                          if (typeof data43.opened !== "boolean") {
                                                                                                                            validate20.errors = [{ instancePath: instancePath + "/items/" + i1 + "/evidence/" + i3 + "/opened", schemaPath: "#/properties/items/items/properties/evidence/items/properties/opened/type", keyword: "type", params: { type: "boolean" }, message: "must be boolean" }];
                                                                                                                            return false;
                                                                                                                          }
                                                                                                                          var valid7 = _errs91 === errors;
                                                                                                                        } else {
                                                                                                                          var valid7 = true;
                                                                                                                        }
                                                                                                                      }
                                                                                                                    }
                                                                                                                  }
                                                                                                                }
                                                                                                              }
                                                                                                            }
                                                                                                          }
                                                                                                        } else {
                                                                                                          validate20.errors = [{ instancePath: instancePath + "/items/" + i1 + "/evidence/" + i3, schemaPath: "#/properties/items/items/properties/evidence/items/type", keyword: "type", params: { type: "object" }, message: "must be object" }];
                                                                                                          return false;
                                                                                                        }
                                                                                                      }
                                                                                                      var valid6 = _errs79 === errors;
                                                                                                      if (!valid6) {
                                                                                                        break;
                                                                                                      }
                                                                                                    }
                                                                                                  } else {
                                                                                                    validate20.errors = [{ instancePath: instancePath + "/items/" + i1 + "/evidence", schemaPath: "#/properties/items/items/properties/evidence/type", keyword: "type", params: { type: "array" }, message: "must be array" }];
                                                                                                    return false;
                                                                                                  }
                                                                                                }
                                                                                                var valid3 = _errs77 === errors;
                                                                                              } else {
                                                                                                var valid3 = true;
                                                                                              }
                                                                                              if (valid3) {
                                                                                                if (data13.source_ref !== void 0) {
                                                                                                  let data50 = data13.source_ref;
                                                                                                  const _errs93 = errors;
                                                                                                  if (errors === _errs93) {
                                                                                                    if (data50 && typeof data50 == "object" && !Array.isArray(data50)) {
                                                                                                      let missing4;
                                                                                                      if (data50.owner === void 0 && (missing4 = "owner") || data50.store === void 0 && (missing4 = "store") || data50.key === void 0 && (missing4 = "key")) {
                                                                                                        validate20.errors = [{ instancePath: instancePath + "/items/" + i1 + "/source_ref", schemaPath: "#/properties/items/items/properties/source_ref/required", keyword: "required", params: { missingProperty: missing4 }, message: "must have required property '" + missing4 + "'" }];
                                                                                                        return false;
                                                                                                      } else {
                                                                                                        const _errs95 = errors;
                                                                                                        for (const key4 in data50) {
                                                                                                          if (!(key4 === "owner" || key4 === "store" || key4 === "key")) {
                                                                                                            validate20.errors = [{ instancePath: instancePath + "/items/" + i1 + "/source_ref", schemaPath: "#/properties/items/items/properties/source_ref/additionalProperties", keyword: "additionalProperties", params: { additionalProperty: key4 }, message: "must NOT have additional properties" }];
                                                                                                            return false;
                                                                                                            break;
                                                                                                          }
                                                                                                        }
                                                                                                        if (_errs95 === errors) {
                                                                                                          if (data50.owner !== void 0) {
                                                                                                            let data51 = data50.owner;
                                                                                                            const _errs96 = errors;
                                                                                                            if (!(data51 === "walle" || data51 === "remy" || data51 === "edna")) {
                                                                                                              validate20.errors = [{ instancePath: instancePath + "/items/" + i1 + "/source_ref/owner", schemaPath: "#/properties/items/items/properties/source_ref/properties/owner/enum", keyword: "enum", params: { allowedValues: schema31.properties.items.items.properties.source_ref.properties.owner.enum }, message: "must be equal to one of the allowed values" }];
                                                                                                              return false;
                                                                                                            }
                                                                                                            var valid8 = _errs96 === errors;
                                                                                                          } else {
                                                                                                            var valid8 = true;
                                                                                                          }
                                                                                                          if (valid8) {
                                                                                                            if (data50.store !== void 0) {
                                                                                                              let data52 = data50.store;
                                                                                                              const _errs97 = errors;
                                                                                                              if (errors === _errs97) {
                                                                                                                if (typeof data52 === "string") {
                                                                                                                  if (func2(data52) < 1) {
                                                                                                                    validate20.errors = [{ instancePath: instancePath + "/items/" + i1 + "/source_ref/store", schemaPath: "#/properties/items/items/properties/source_ref/properties/store/minLength", keyword: "minLength", params: { limit: 1 }, message: "must NOT have fewer than 1 characters" }];
                                                                                                                    return false;
                                                                                                                  }
                                                                                                                } else {
                                                                                                                  validate20.errors = [{ instancePath: instancePath + "/items/" + i1 + "/source_ref/store", schemaPath: "#/properties/items/items/properties/source_ref/properties/store/type", keyword: "type", params: { type: "string" }, message: "must be string" }];
                                                                                                                  return false;
                                                                                                                }
                                                                                                              }
                                                                                                              var valid8 = _errs97 === errors;
                                                                                                            } else {
                                                                                                              var valid8 = true;
                                                                                                            }
                                                                                                            if (valid8) {
                                                                                                              if (data50.key !== void 0) {
                                                                                                                let data53 = data50.key;
                                                                                                                const _errs99 = errors;
                                                                                                                if (errors === _errs99) {
                                                                                                                  if (typeof data53 === "string") {
                                                                                                                    if (func2(data53) < 1) {
                                                                                                                      validate20.errors = [{ instancePath: instancePath + "/items/" + i1 + "/source_ref/key", schemaPath: "#/properties/items/items/properties/source_ref/properties/key/minLength", keyword: "minLength", params: { limit: 1 }, message: "must NOT have fewer than 1 characters" }];
                                                                                                                      return false;
                                                                                                                    }
                                                                                                                  } else {
                                                                                                                    validate20.errors = [{ instancePath: instancePath + "/items/" + i1 + "/source_ref/key", schemaPath: "#/properties/items/items/properties/source_ref/properties/key/type", keyword: "type", params: { type: "string" }, message: "must be string" }];
                                                                                                                    return false;
                                                                                                                  }
                                                                                                                }
                                                                                                                var valid8 = _errs99 === errors;
                                                                                                              } else {
                                                                                                                var valid8 = true;
                                                                                                              }
                                                                                                            }
                                                                                                          }
                                                                                                        }
                                                                                                      }
                                                                                                    } else {
                                                                                                      validate20.errors = [{ instancePath: instancePath + "/items/" + i1 + "/source_ref", schemaPath: "#/properties/items/items/properties/source_ref/type", keyword: "type", params: { type: "object" }, message: "must be object" }];
                                                                                                      return false;
                                                                                                    }
                                                                                                  }
                                                                                                  var valid3 = _errs93 === errors;
                                                                                                } else {
                                                                                                  var valid3 = true;
                                                                                                }
                                                                                                if (valid3) {
                                                                                                  if (data13.prior_id !== void 0) {
                                                                                                    let data54 = data13.prior_id;
                                                                                                    const _errs101 = errors;
                                                                                                    if (typeof data54 !== "string" && data54 !== null) {
                                                                                                      validate20.errors = [{ instancePath: instancePath + "/items/" + i1 + "/prior_id", schemaPath: "#/properties/items/items/properties/prior_id/type", keyword: "type", params: { type: schema31.properties.items.items.properties.prior_id.type }, message: "must be string,null" }];
                                                                                                      return false;
                                                                                                    }
                                                                                                    var valid3 = _errs101 === errors;
                                                                                                  } else {
                                                                                                    var valid3 = true;
                                                                                                  }
                                                                                                }
                                                                                              }
                                                                                            }
                                                                                          }
                                                                                        }
                                                                                      }
                                                                                    }
                                                                                  }
                                                                                }
                                                                              }
                                                                            }
                                                                          }
                                                                        }
                                                                      }
                                                                    }
                                                                  }
                                                                }
                                                              }
                                                            }
                                                          }
                                                        }
                                                      }
                                                    }
                                                  }
                                                }
                                              }
                                            }
                                          } else {
                                            validate20.errors = [{ instancePath: instancePath + "/items/" + i1, schemaPath: "#/properties/items/items/type", keyword: "type", params: { type: "object" }, message: "must be object" }];
                                            return false;
                                          }
                                        }
                                        var valid2 = _errs24 === errors;
                                        if (!valid2) {
                                          break;
                                        }
                                      }
                                    } else {
                                      validate20.errors = [{ instancePath: instancePath + "/items", schemaPath: "#/properties/items/type", keyword: "type", params: { type: "array" }, message: "must be array" }];
                                      return false;
                                    }
                                  }
                                  var valid0 = _errs22 === errors;
                                } else {
                                  var valid0 = true;
                                }
                              }
                            }
                          }
                        }
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }
    } else {
      validate20.errors = [{ instancePath, schemaPath: "#/type", keyword: "type", params: { type: "object" }, message: "must be object" }];
      return false;
    }
  }
  validate20.errors = vErrors;
  return errors === 0;
}
validate20.evaluated = { "props": true, "dynamicProps": false, "dynamicItems": false };
