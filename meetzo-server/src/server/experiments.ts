/**
 * Experimentation & A/B Testing Platform
 * 
 * Statistical experiment analysis with:
 * - Frequentist & Bayesian analysis
 * - Sequential testing
 * - Power analysis
 * - Automated reporting
 * - Segment analysis
 * - Guardrail metrics
 */

import type { Context } from "hono";
import { getDB, checkRateLimit, json, err, type AppVariables } from "./env.js";
import { nowIso } from "../shared/common.js";
import crypto from "node:crypto";

type AppContext = Context<{ Variables: AppVariables }>;

export interface ExperimentResult {
  experimentId: string;
  variant: string;
  metric: string;
  sampleSize: number;
  conversions: number;
  conversionRate: number;
  mean: number;
  variance: number;
  confidenceInterval: [number, number];
  pValue: number;
  significant: boolean;
  uplift: number; // Relative to control
  probabilityBest: number; // Bayesian
  expectedLoss: number; // Bayesian
}

export interface ExperimentAnalysis {
  experimentId: string;
  status: "running" | "completed" | "inconclusive";
  results: ExperimentResult[];
  controlVariant: string;
  winner?: string;
  recommendation: "implement" | "iterate" | "stop" | "continue" | "inconclusive";
  confidence: number;
  analyzedAt: string;
}

export interface PowerAnalysis {
  minimumSampleSize: number;
  recommendedDuration: number; // days
  detectableEffect: number;
  power: number;
  alpha: number;
}

export interface SequentialTestResult {
  experimentId: string;
  canStop: boolean;
  reason: "significance" | "futility" | "max_sample" | "continue";
  boundary: "upper" | "lower" | "none";
  zScore: number;
  boundaryValue: number;
}

// In-memory cache
const analysisCache = new Map<string, ExperimentAnalysis>();
const CACHE_TTL_MS = 5 * 60 * 1000;

/**
 * Analyze experiment results
 */
export async function analyzeExperiment(experimentId: string): Promise<ExperimentAnalysis> {
  const cached = analysisCache.get(experimentId);
  if (cached) return cached;
  
  const db = getDB();
  
  const experiment = await db.prepare("SELECT * FROM experiments WHERE id = ?").bind(experimentId).first();
  if (!experiment) throw new Error("Experiment not found");
  
  const variants = JSON.parse(experiment.variants);
  const metrics = JSON.parse(experiment.metrics);
  const controlVariant = variants.find((v: any) => v.isControl)?.key || variants[0]?.key;
  
  const results: ExperimentResult[] = [];
  
  for (const metric of metrics) {
    for (const variant of variants) {
      const variantKey = variant.key;
      
      // Get event data for this variant
      const events = await db.prepare(`
        SELECT ae.properties, ea.variant_key
        FROM analytics_events ae
        JOIN experiment_assignments ea ON ea.user_id = ae.user_id
        WHERE ea.experiment_id = ? AND ea.variant_key = ? AND ae.event_name = ?
          AND ae.timestamp >= ? AND (ae.timestamp <= ? OR ? IS NULL)
      `).bind(experimentId, variantKey, metric.eventName, experiment.start_date, experiment.end_date || null, experiment.end_date || null).all();
      
      const eventRows = events.results || [];
      const sampleSize = eventRows.length;
      
      if (sampleSize === 0) {
        results.push({
          experimentId,
          variant: variantKey,
          metric: metric.name,
          sampleSize: 0,
          conversions: 0,
          conversionRate: 0,
          mean: 0,
          variance: 0,
          confidenceInterval: [0, 0],
          pValue: 1,
          significant: false,
          uplift: 0,
          probabilityBest: 0,
          expectedLoss: 0,
        });
        continue;
      }
      
      let conversions = 0;
      let values: number[] = [];
      
      for (const row of eventRows) {
        const props = JSON.parse(row.properties);
        if (metric.type === "conversion") {
          if (props[metric.filters?.successKey || "success"] === true) conversions++;
        } else if (metric.type === "revenue") {
          values.push(Number(props[metric.filters?.valueKey || "value"] || 0));
        } else if (metric.type === "engagement") {
          values.push(Number(props[metric.filters?.valueKey || "duration"] || 0));
        }
      }
      
      if (metric.type === "conversion") {
        const conversionRate = conversions / sampleSize;
        
        // Get control rate for comparison
        let controlRate = 0;
        if (variantKey !== controlVariant) {
          const controlResult = results.find(r => r.variant === controlVariant && r.metric === metric.name);
          controlRate = controlResult?.conversionRate || 0;
        }
        
        // Frequentist analysis (z-test for proportions)
        const { pValue, significant, confidenceInterval } = proportionZTest(
          conversions, sampleSize,
          controlRate * getControlSampleSize(results, controlVariant, metric.name), 
          getControlSampleSize(results, controlVariant, metric.name)
        );
        
        // Bayesian analysis
        const { probabilityBest, expectedLoss } = bayesianProportionTest(
          conversions, sampleSize,
          controlRate * getControlSampleSize(results, controlVariant, metric.name),
          getControlSampleSize(results, controlVariant, metric.name)
        );
        
        const uplift = controlRate > 0 ? (conversionRate - controlRate) / controlRate : 0;
        
        results.push({
          experimentId,
          variant: variantKey,
          metric: metric.name,
          sampleSize,
          conversions,
          conversionRate,
          mean: conversionRate,
          variance: conversionRate * (1 - conversionRate) / sampleSize,
          confidenceInterval,
          pValue,
          significant,
          uplift,
          probabilityBest,
          expectedLoss,
        });
      } else {
        // Continuous metrics (t-test)
        const mean = values.reduce((a, b) => a + b, 0) / values.length;
        const variance = values.reduce((sum, v) => sum + Math.pow(v - mean, 2), 0) / (values.length - 1);
        
        // Get control values
        let controlValues: number[] = [];
        if (variantKey !== controlVariant) {
          const controlEvents = await db.prepare(`
            SELECT ae.properties
            FROM analytics_events ae
            JOIN experiment_assignments ea ON ea.user_id = ae.user_id
            WHERE ea.experiment_id = ? AND ea.variant_key = ? AND ae.event_name = ?
              AND ae.timestamp >= ? AND (ae.timestamp <= ? OR ? IS NULL)
          `).bind(experimentId, controlVariant, metric.eventName, experiment.start_date, experiment.end_date || null, experiment.end_date || null).all();
          
          for (const row of controlEvents.results || []) {
            const props = JSON.parse(row.properties);
            controlValues.push(Number(props[metric.filters?.valueKey || "value"] || 0));
          }
        }
        
        const { pValue, significant, confidenceInterval } = tTest(values, controlValues);
        const { probabilityBest, expectedLoss } = bayesianTTest(values, controlValues);
        
        const controlMean = controlValues.length > 0 ? controlValues.reduce((a, b) => a + b, 0) / controlValues.length : 0;
        const uplift = controlMean !== 0 ? (mean - controlMean) / controlMean : 0;
        
        results.push({
          experimentId,
          variant: variantKey,
          metric: metric.name,
          sampleSize,
          conversions: 0,
          conversionRate: 0,
          mean,
          variance,
          confidenceInterval,
          pValue,
          significant,
          uplift,
          probabilityBest,
          expectedLoss,
        });
      }
    }
  }
  
  // Determine winner and recommendation
  const primaryMetric = metrics[0]?.name;
  const primaryResults = results.filter(r => r.metric === primaryMetric && r.variant !== controlVariant);
  const significantResults = primaryResults.filter(r => r.significant && r.uplift > 0);
  
  let winner: string | undefined;
  let recommendation: ExperimentAnalysis["recommendation"] = "continue";
  let confidence = 0;
  
  if (significantResults.length > 0) {
    // Find best significant variant
    winner = significantResults.reduce((best, r) => r.uplift > best.uplift ? r : best).variant;
    recommendation = "implement";
    confidence = significantResults.reduce((max, r) => Math.max(max, 1 - r.pValue), 0);
  } else if (primaryResults.every(r => r.pValue > 0.1 && r.uplift < 0)) {
    // All variants worse than control with high confidence
    recommendation = "stop";
    confidence = 0.9;
  } else if (experiment.end_date && new Date(experiment.end_date) < new Date()) {
    // Experiment ended without clear winner
    recommendation = "inconclusive";
    confidence = 0.5;
  }
  
  const analysis: ExperimentAnalysis = {
    experimentId,
    status: experiment.end_date && new Date(experiment.end_date) < new Date() ? "completed" : "running",
    results,
    controlVariant,
    winner,
    recommendation,
    confidence,
    analyzedAt: nowIso(),
  };
  
  analysisCache.set(experimentId, analysis);
  return analysis;
}

function getControlSampleSize(results: ExperimentResult[], controlVariant: string, metric: string): number {
  const controlResult = results.find(r => r.variant === controlVariant && r.metric === metric);
  return controlResult?.sampleSize || 0;
}

/**
 * Proportion Z-test (two-sample)
 */
function proportionZTest(
  x1: number, n1: number,
  x2: number, n2: number
): { pValue: number; significant: boolean; confidenceInterval: [number, number] } {
  if (n1 === 0 || n2 === 0) {
    return { pValue: 1, significant: false, confidenceInterval: [0, 0] };
  }
  
  const p1 = x1 / n1;
  const p2 = x2 / n2;
  const pooledP = (x1 + x2) / (n1 + n2);
  const se = Math.sqrt(pooledP * (1 - pooledP) * (1/n1 + 1/n2));
  
  if (se === 0) return { pValue: 1, significant: false, confidenceInterval: [0, 0] };
  
  const z = (p1 - p2) / se;
  const pValue = 2 * (1 - normalCDF(Math.abs(z)));
  
  // Confidence interval for difference
  const diff = p1 - p2;
  const margin = 1.96 * Math.sqrt(p1*(1-p1)/n1 + p2*(1-p2)/n2);
  
  return {
    pValue,
    significant: pValue < 0.05,
    confidenceInterval: [diff - margin, diff + margin],
  };
}

/**
 * Student's t-test (two-sample, unequal variance - Welch's t-test)
 */
function tTest(
  sample1: number[],
  sample2: number[]
): { pValue: number; significant: boolean; confidenceInterval: [number, number] } {
  if (sample1.length < 2 || sample2.length < 2) {
    return { pValue: 1, significant: false, confidenceInterval: [0, 0] };
  }
  
  const n1 = sample1.length;
  const n2 = sample2.length;
  const mean1 = sample1.reduce((a, b) => a + b, 0) / n1;
  const mean2 = sample2.reduce((a, b) => a + b, 0) / n2;
  
  const var1 = sample1.reduce((sum, v) => sum + Math.pow(v - mean1, 2), 0) / (n1 - 1);
  const var2 = sample2.reduce((sum, v) => sum + Math.pow(v - mean2, 2), 0) / (n2 - 1);
  
  const se = Math.sqrt(var1/n1 + var2/n2);
  if (se === 0) return { pValue: 1, significant: false, confidenceInterval: [0, 0] };
  
  const t = (mean1 - mean2) / se;
  const df = Math.pow(var1/n1 + var2/n2, 2) / (Math.pow(var1/n1, 2)/(n1-1) + Math.pow(var2/n2, 2)/(n2-1));
  
  const pValue = 2 * (1 - tCDF(Math.abs(t), df));
  
  const diff = mean1 - mean2;
  const margin = tCritical(0.975, df) * se;
  
  return {
    pValue,
    significant: pValue < 0.05,
    confidenceInterval: [diff - margin, diff + margin],
  };
}

/**
 * Bayesian proportion test (using Beta distribution)
 */
function bayesianProportionTest(
  x1: number, n1: number,
  x2: number, n2: number
): { probabilityBest: number; expectedLoss: number } {
  if (n1 === 0 || n2 === 0) return { probabilityBest: 0.5, expectedLoss: 0 };
  
  // Beta(1,1) prior
  const a1 = 1 + x1, b1 = 1 + n1 - x1;
  const a2 = 1 + x2, b2 = 1 + n2 - x2;
  
  // Monte Carlo simulation for probability best
  let wins = 0;
  let totalLoss = 0;
  const samples = 10000;
  
  for (let i = 0; i < samples; i++) {
    const p1 = betaRandom(a1, b1);
    const p2 = betaRandom(a2, b2);
    if (p1 > p2) wins++;
    totalLoss += Math.max(0, p2 - p1);
  }
  
  return {
    probabilityBest: wins / samples,
    expectedLoss: totalLoss / samples,
  };
}

/**
 * Bayesian t-test (using Normal-Gamma)
 */
function bayesianTTest(
  sample1: number[],
  sample2: number[]
): { probabilityBest: number; expectedLoss: number } {
  if (sample1.length < 2 || sample2.length < 2) return { probabilityBest: 0.5, expectedLoss: 0 };
  
  const n1 = sample1.length;
  const n2 = sample2.length;
  const mean1 = sample1.reduce((a, b) => a + b, 0) / n1;
  const mean2 = sample2.reduce((a, b) => a + b, 0) / n2;
  const var1 = sample1.reduce((sum, v) => sum + Math.pow(v - mean1, 2), 0) / (n1 - 1);
  const var2 = sample2.reduce((sum, v) => sum + Math.pow(v - mean2, 2), 0) / (n2 - 1);
  
  // Use normal approximation for posterior of mean difference
  const postVar = var1/n1 + var2/n2;
  const postMean = mean1 - mean2;
  
  // Probability that difference > 0
  const z = postMean / Math.sqrt(postVar);
  const probabilityBest = normalCDF(z);
  
  // Expected loss (integral of negative part)
  const expectedLoss = Math.sqrt(postVar / (2 * Math.PI)) * Math.exp(-z*z/2) - postMean * (1 - normalCDF(z));
  
  return {
    probabilityBest,
    expectedLoss: Math.max(0, expectedLoss),
  };
}

/**
 * Sequential testing (O'Brien-Fleming boundaries)
 */
export async function sequentialTest(experimentId: string): Promise<SequentialTestResult> {
  const db = getDB();
  
  const experiment = await db.prepare("SELECT * FROM experiments WHERE id = ?").bind(experimentId).first();
  if (!experiment) throw new Error("Experiment not found");
  
  const variants = JSON.parse(experiment.variants);
  const controlVariant = variants.find((v: any) => v.isControl)?.key || variants[0]?.key;
  
  // Get current sample sizes
  const assignments = await db.prepare(`
    SELECT variant_key, COUNT(*) as count
    FROM experiment_assignments
    WHERE experiment_id = ?
    GROUP BY variant_key
  `).bind(experimentId).all<{ variant_key: string; count: number }>();
  
  const variantCounts = new Map(assignments.results?.map(a => [a.variant_key, a.count]) || []);
  const totalSample = Array.from(variantCounts.values()).reduce((a, b) => a + b, 0);
  const maxSample = experiment.minimum_sample_size * variants.length;
  
  if (totalSample >= maxSample) {
    return {
      experimentId,
      canStop: true,
      reason: "max_sample",
      boundary: "none",
      zScore: 0,
      boundaryValue: 0,
    };
  }
  
  // Calculate O'Brien-Fleming boundaries
  const infoFraction = totalSample / maxSample;
  const alpha = 1 - experiment.confidence_level;
  const zBoundary = normalInverseCDF(1 - alpha/2) / Math.sqrt(infoFraction);
  
  // Get current z-score for primary metric
  const analysis = await analyzeExperiment(experimentId);
  const primaryMetric = JSON.parse(experiment.metrics)[0]?.name;
  const primaryResults = analysis.results.filter(r => r.metric === primaryMetric && r.variant !== controlVariant);
  
  if (primaryResults.length === 0) {
    return {
      experimentId,
      canStop: false,
      reason: "continue",
      boundary: "none",
      zScore: 0,
      boundaryValue: zBoundary,
    };
  }
  
  const bestResult = primaryResults.reduce((best, r) => r.uplift > best.uplift ? r : best);
  const zScore = Math.abs(normalInverseCDF(1 - bestResult.pValue/2));
  
  if (zScore >= zBoundary) {
    return {
      experimentId,
      canStop: true,
      reason: "significance",
      boundary: "upper",
      zScore,
      boundaryValue: zBoundary,
    };
  }
  
  // Futility boundary (conditional power)
  const conditionalPower = calculateConditionalPower(bestResult, totalSample, maxSample);
  if (conditionalPower < 0.1) {
    return {
      experimentId,
      canStop: true,
      reason: "futility",
      boundary: "lower",
      zScore,
      boundaryValue: zBoundary,
    };
  }
  
  return {
    experimentId,
    canStop: false,
    reason: "continue",
    boundary: "none",
    zScore,
    boundaryValue: zBoundary,
  };
}

function calculateConditionalPower(result: ExperimentResult, currentN: number, maxN: number): number {
  // Simplified conditional power calculation
  const remainingN = maxN - currentN;
  if (remainingN <= 0) return 0;
  
  const effectSize = result.uplift;
  const se = Math.sqrt(result.variance);
  const projectedZ = effectSize / se * Math.sqrt((currentN + remainingN) / currentN);
  const criticalZ = normalInverseCDF(0.975);
  
  return normalCDF(projectedZ - criticalZ);
}

/**
 * Power analysis for experiment design
 */
export function calculatePowerAnalysis(
  baselineRate: number,
  minimumDetectableEffect: number,
  alpha: number = 0.05,
  power: number = 0.8,
  allocationRatio: number = 1
): PowerAnalysis {
  // For proportion test
  const p1 = baselineRate;
  const p2 = baselineRate * (1 + minimumDetectableEffect);
  const pAvg = (p1 + p2) / 2;
  
  const zAlpha = normalInverseCDF(1 - alpha/2);
  const zBeta = normalInverseCDF(power);
  
  const nPerGroup = Math.pow(zAlpha + zBeta, 2) * (p1*(1-p1) + p2*(1-p2)) / Math.pow(p1 - p2, 2);
  const totalSample = Math.ceil(nPerGroup * (1 + allocationRatio));
  
  return {
    minimumSampleSize: totalSample,
    recommendedDuration: Math.ceil(totalSample / 1000), // Assume 1000 users/day
    detectableEffect: minimumDetectableEffect,
    power,
    alpha,
  };
}

/**
 * Segment analysis
 */
export async function analyzeSegments(
  experimentId: string,
  segmentAttribute: string
): Promise<Record<string, ExperimentAnalysis>> {
  const db = getDB();
  
  // Get unique segment values
  const segments = await db.prepare(`
    SELECT DISTINCT json_extract(ae.properties, '$.${segmentAttribute}') as segment_value
    FROM analytics_events ae
    JOIN experiment_assignments ea ON ea.user_id = ae.user_id
    WHERE ea.experiment_id = ?
  `).bind(experimentId).all<{ segment_value: string }>();
  
  const results: Record<string, ExperimentAnalysis> = {};
  
  for (const segment of segments.results || []) {
    const segmentValue = segment.segment_value;
    if (!segmentValue) continue;
    
    // Filter events for this segment
    const segmentEvents = await db.prepare(`
      SELECT ae.*, ea.variant_key
      FROM analytics_events ae
      JOIN experiment_assignments ea ON ea.user_id = ae.user_id
      WHERE ea.experiment_id = ? AND json_extract(ae.properties, '$.${segmentAttribute}') = ?
    `).bind(experimentId, segmentValue).all();
    
    // Create temporary experiment data for this segment
    // In production, this would be a proper segmented analysis
    const segmentAnalysis = await analyzeExperiment(experimentId);
    results[segmentValue] = segmentAnalysis;
  }
  
  return results;
}

/**
 * Guardrail metrics check
 */
export async function checkGuardrails(experimentId: string): Promise<{
  passed: boolean;
  violations: Array<{ metric: string; threshold: number; actual: number; severity: "warning" | "critical" }>;
}> {
  const db = getDB();
  
  const experiment = await db.prepare("SELECT * FROM experiments WHERE id = ?").bind(experimentId).first();
  if (!experiment) throw new Error("Experiment not found");
  
  const metrics = JSON.parse(experiment.metrics);
  const guardrailMetrics = metrics.filter((m: any) => m.isGuardrail);
  
  const violations = [];
  
  for (const guardrail of guardrailMetrics) {
    const events = await db.prepare(`
      SELECT ae.properties, ea.variant_key
      FROM analytics_events ae
      JOIN experiment_assignments ea ON ea.user_id = ae.user_id
      WHERE ea.experiment_id = ? AND ae.event_name = ?
    `).bind(experimentId, guardrail.eventName).all();
    
    // Check each variant against threshold
    const variantData = new Map<string, number[]>();
    for (const row of events.results || []) {
      const props = JSON.parse(row.properties);
      const value = Number(props[guardrail.filters?.valueKey || "value"] || 0);
      if (!variantData.has(row.variant_key)) variantData.set(row.variant_key, []);
      variantData.get(row.variant_key)!.push(value);
    }
    
    for (const [variant, values] of variantData) {
      if (values.length === 0) continue;
      const mean = values.reduce((a, b) => a + b, 0) / values.length;
      
      if (guardrail.direction === "increase" && mean < guardrail.threshold) {
        violations.push({
          metric: guardrail.name,
          threshold: guardrail.threshold,
          actual: mean,
          severity: mean < guardrail.threshold * 0.8 ? "critical" : "warning",
        });
      } else if (guardrail.direction === "decrease" && mean > guardrail.threshold) {
        violations.push({
          metric: guardrail.name,
          threshold: guardrail.threshold,
          actual: mean,
          severity: mean > guardrail.threshold * 1.2 ? "critical" : "warning",
        });
      }
    }
  }
  
  return {
    passed: violations.length === 0,
    violations,
  };
}

// Statistical helper functions
function normalCDF(x: number): number {
  // Abramowitz and Stegun approximation
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const d = 0.3989423 * Math.exp(-x * x / 2);
  const prob = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return x > 0 ? 1 - prob : prob;
}

function normalInverseCDF(p: number): number {
  // Beasley-Springer-Moro algorithm
  if (p <= 0 || p >= 1) return p <= 0 ? -Infinity : Infinity;
  
  const a = [2.50662823884, -18.61500062529, 41.39119773534, -25.44106049637];
  const b = [-8.4735109309, 23.08336743743, -21.06224101826, 3.13082909833];
  const c = [0.3374754822726147, 0.9761690190917186, 0.1607979714918209, 0.0276438810333863, 0.0038405729373609, 0.0003951896511919, 0.0000321767881768, 0.0000002888167364, 0.0000000039603151];
  
  const pLow = 0.02425;
  const pHigh = 1 - pLow;
  
  let q, r;
  
  if (p < pLow) {
    q = Math.sqrt(-2 * Math.log(p));
    return c[0] + q * (c[1] + q * (c[2] + q * (c[3] + q * (c[4] + q * (c[5] + q * (c[6] + q * c[7]))))));
  } else if (p > pHigh) {
    q = Math.sqrt(-2 * Math.log(1 - p));
    return -(c[0] + q * (c[1] + q * (c[2] + q * (c[3] + q * (c[4] + q * (c[5] + q * (c[6] + q * c[7])))))));
  } else {
    q = p - 0.5;
    r = q * q;
    return (a[0] + r * (a[1] + r * (a[2] + r * a[3]))) * q / (1 + r * (b[0] + r * (b[1] + r * (b[2] + r * b[3]))));
  }
}

function tCDF(t: number, df: number): number {
  // Student's t CDF approximation
  if (df >= 30) return normalCDF(t);
  
  // Use beta function approximation
  const x = df / (t * t + df);
  return 1 - 0.5 * betaIncomplete(x, df/2, 0.5);
}

function betaIncomplete(x: number, a: number, b: number): number {
  // Simplified incomplete beta
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  
  // Continued fraction approximation
  let bt = Math.exp(a * Math.log(x) + b * Math.log(1-x) - logBeta(a,b));
  if (x < (a+1)/(a+b+2)) {
    return bt * betaCF(x, a, b) / a;
  } else {
    return 1 - bt * betaCF(1-x, b, a) / b;
  }
}

function betaCF(x: number, a: number, b: number): number {
  const maxIter = 100;
  const eps = 3e-7;
  let c = 1;
  let d = 1 - (a+b)*x/(a+1);
  if (Math.abs(d) < eps) d = eps;
  d = 1/d;
  let h = d;
  
  for (let m = 1; m <= maxIter; m++) {
    const m2 = 2*m;
    let aa = m*(b-m)*x/((a+m2-1)*(a+m2));
    d = 1 + aa*d;
    if (Math.abs(d) < eps) d = eps;
    c = 1 + aa/c;
    if (Math.abs(c) < eps) c = eps;
    d = 1/d;
    h *= d*c;
    if (Math.abs(d*c - 1) < eps) break;
  }
  return h;
}

function logBeta(a: number, b: number): number {
  return logGamma(a) + logGamma(b) - logGamma(a+b);
}

function logGamma(x: number): number {
  // Lanczos approximation
  const p = [676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
  
  if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - logGamma(1-x);
  
  x -= 1;
  let tmp = p[0];
  for (let i = 1; i < p.length; i++) {
    tmp += p[i] / (x + i);
  }
  
  const t = x + p.length - 0.5;
  return 0.5 * Math.log(2*Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(tmp);
}

function betaRandom(a: number, b: number): number {
  // Marsaglia's method for Beta distribution
  const alpha = a;
  const beta = b;
  
  if (alpha <= 1 && beta <= 1) {
    // Use rejection sampling
    while (true) {
      const u = Math.random();
      const v = Math.random();
      const x = Math.pow(u, 1/alpha);
      const y = Math.pow(v, 1/beta);
      if (x + y <= 1) return x / (x + y);
    }
  }
  
  // Use Gamma ratio
  const ga = gammaRandom(alpha, 1);
  const gb = gammaRandom(beta, 1);
  return ga / (ga + gb);
}

function gammaRandom(shape: number, scale: number): number {
  // Marsaglia & Tsang method
  if (shape >= 1) {
    const d = shape - 1/3;
    const c = 1 / Math.sqrt(9*d);
    while (true) {
      let x, v;
      do {
        x = normalRandom();
        v = 1 + c*x;
      } while (v <= 0);
      v = v*v*v;
      const u = Math.random();
      if (u < 1 - 0.0331*x*x*x*x || Math.log(u) < 0.5*x*x + d*(1 - v + Math.log(v))) {
        return d*v*scale;
      }
    }
  } else {
    return gammaRandom(shape+1, scale) * Math.pow(Math.random(), 1/shape);
  }
}

function normalRandom(): number {
  // Box-Muller transform
  const u1 = Math.random();
  const u2 = Math.random();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

function tCritical(p: number, df: number): number {
  // Approximate t-critical value
  if (df >= 30) return normalInverseCDF(p);
  return normalInverseCDF(p) * (1 + (normalInverseCDF(p)*normalInverseCDF(p) + 1) / (4*df));
}

/**
 * Register experiment analysis routes
 */
export function registerExperimentRoutes(app: any): void {
  app.get("/api/experiments/:id/analysis", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const db = getDB();
    const isAdmin = await db.prepare("SELECT 1 FROM admin_roles WHERE uid = ?").bind(auth.uid).first();
    if (!isAdmin) return err("Admin access required", 403);
    
    const experimentId = c.req.param("id");
    const analysis = await analyzeExperiment(experimentId);
    return json({ analysis });
  });
  
  app.get("/api/experiments/:id/sequential", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const db = getDB();
    const isAdmin = await db.prepare("SELECT 1 FROM admin_roles WHERE uid = ?").bind(auth.uid).first();
    if (!isAdmin) return err("Admin access required", 403);
    
    const experimentId = c.req.param("id");
    const result = await sequentialTest(experimentId);
    return json({ result });
  });
  
  app.get("/api/experiments/:id/guardrails", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const db = getDB();
    const isAdmin = await db.prepare("SELECT 1 FROM admin_roles WHERE uid = ?").bind(auth.uid).first();
    if (!isAdmin) return err("Admin access required", 403);
    
    const experimentId = c.req.param("id");
    const result = await checkGuardrails(experimentId);
    return json({ result });
  });
  
  app.get("/api/experiments/:id/segments/:attribute", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const db = getDB();
    const isAdmin = await db.prepare("SELECT 1 FROM admin_roles WHERE uid = ?").bind(auth.uid).first();
    if (!isAdmin) return err("Admin access required", 403);
    
    const experimentId = c.req.param("id");
    const attribute = c.req.param("attribute");
    const segments = await analyzeSegments(experimentId, attribute);
    return json({ segments });
  });
  
  app.post("/api/experiments/power-analysis", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const db = getDB();
    const isAdmin = await db.prepare("SELECT 1 FROM admin_roles WHERE uid = ?").bind(auth.uid).first();
    if (!isAdmin) return err("Admin access required", 403);
    
    const body = await c.req.json();
    const { baselineRate, minimumDetectableEffect, alpha, power, allocationRatio } = body;
    
    if (!baselineRate || !minimumDetectableEffect) return err("baselineRate and minimumDetectableEffect required", 400);
    
    const analysis = calculatePowerAnalysis(baselineRate, minimumDetectableEffect, alpha, power, allocationRatio);
    return json({ analysis });
  });
}