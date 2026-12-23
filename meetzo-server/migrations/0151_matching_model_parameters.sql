-- Persist the learned scoring parameters alongside their holdout metrics so
-- recommendation workers can load the same trained model after a restart.
ALTER TABLE matching_model_metrics
  ADD COLUMN model_parameters TEXT NOT NULL DEFAULT '{}';
