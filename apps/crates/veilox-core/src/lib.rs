//! Local inspection of sensitive data in text.

mod detectors;
mod harness;
mod policy;
mod redact;

pub use detectors::{Finding, RuleId};
pub use harness::{
    Decision, InspectionError, MAX_INPUT_BYTES, find_matching_lines, inspect, inspect_with_policy,
};
pub use policy::{Action, EmailAction, Policy, PolicyError};
